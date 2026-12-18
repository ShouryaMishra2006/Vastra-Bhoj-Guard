"""
AWS Lambda handlers for BhojGuard:
  - evaluate_handler: evaluates food safety, persists batch, starts Step Functions waitForTaskToken
  - claim_handler: enforces Cedar policies + DynamoDB conditional claim + Step Functions SendTaskSuccess
  - timeout_handler: catches Step Functions States.Timeout and auto-routes unclaimed batch to COMPOST_BIOGAS
"""

from __future__ import annotations

import json
import os
import time
import uuid
from typing import Any

from .cedar_eval import CedarRequest, evaluate_bhojguard_policy
from .engine import evaluate_food_safety
from .explainer import explain_assessment, synthesize_polly_audio


def _json_response(status: int, payload: dict[str, Any]) -> dict[str, Any]:
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(payload),
    }


def evaluate_handler(event: dict[str, Any], _context: Any = None) -> dict[str, Any]:
    body = json.loads(event.get("body") or "{}") if isinstance(event.get("body"), str) else event
    try:
        assessment = evaluate_food_safety(
            food_class=body["foodClass"],
            container_depth=body.get("containerDepth", "MEDIUM"),
            hours_unrefrigerated=float(body["hoursUnrefrigerated"]),
            pickup_eta_minutes=int(body.get("pickupEtaMinutes", 30)),
            ambient_temp_c=float(body["ambientTempC"]),
        )
    except (KeyError, ValueError, TypeError) as exc:
        return _json_response(400, {"error": str(exc)})

    batch_id = body.get("batchId") or f"BATCH-{uuid.uuid4().hex[:8].upper()}"
    explanation = explain_assessment(assessment)
    polly = synthesize_polly_audio(explanation.english, language=body.get("language", "en"))

    table_name = os.getenv("TABLE_FOOD_BATCHES")
    if table_name and os.getenv("FOGSHIELD_USE_AWS") == "true":
        import boto3  # type: ignore

        ddb = boto3.client("dynamodb", region_name=os.getenv("AWS_REGION", "ap-southeast-1"))
        now_ms = int(time.time() * 1000)
        status = "OPEN" if assessment.verdict == "DONATE_TIER_A" else assessment.recommended_route
        ddb.put_item(
            TableName=table_name,
            Item={
                "PK": {"S": f"BATCH#{batch_id}"},
                "SK": {"S": "META"},
                "batchId": {"S": batch_id},
                "status": {"S": status},
                "verdict": {"S": assessment.verdict},
                "remainingSafeMinutes": {"N": str(assessment.remaining_safe_minutes)},
                "foodClass": {"S": assessment.food_class},
                "updatedAtMs": {"N": str(now_ms)},
            },
        )

    return _json_response(
        200,
        {
            "batchId": batch_id,
            "assessment": assessment.to_dict(),
            "explanation": explanation.to_dict(),
            "audio": polly,
        },
    )


def claim_handler(event: dict[str, Any], _context: Any = None) -> dict[str, Any]:
    body = json.loads(event.get("body") or "{}") if isinstance(event.get("body"), str) else event
    try:
        assessment = evaluate_food_safety(
            food_class=body["foodClass"],
            container_depth=body.get("containerDepth", "MEDIUM"),
            hours_unrefrigerated=float(body["hoursUnrefrigerated"]),
            pickup_eta_minutes=int(body.get("pickupEtaMinutes", 30)),
            ambient_temp_c=float(body["ambientTempC"]),
        )
    except (KeyError, ValueError, TypeError) as exc:
        return _json_response(400, {"error": str(exc)})

    batch_id = str(body.get("batchId", "BATCH-UNKNOWN"))
    org_id = str(body.get("orgId", "NGO-DEMO"))
    action = str(body.get("action", "claim"))
    recipient_type = str(body.get("recipientType", "COMMUNITY_KITCHEN"))

    decision = evaluate_bhojguard_policy(
        CedarRequest(
            principal_id=org_id,
            action=action,
            batch_id=batch_id,
            assessment=assessment,
            recipient_type=recipient_type,
            pickup_eta_minutes=int(body.get("pickupEtaMinutes", assessment.pickup_eta_minutes)),
        )
    )
    if decision.decision != "ALLOW":
        return _json_response(
            403,
            {
                "batchId": batch_id,
                "cedar": decision.to_dict(),
                "assessment": assessment.to_dict(),
            },
        )

    table_name = os.getenv("TABLE_FOOD_BATCHES")
    if table_name and os.getenv("FOGSHIELD_USE_AWS") == "true" and action == "claim":
        import boto3  # type: ignore

        ddb = boto3.client("dynamodb", region_name=os.getenv("AWS_REGION", "ap-southeast-1"))
        try:
            resp = ddb.update_item(
                TableName=table_name,
                Key={"PK": {"S": f"BATCH#{batch_id}"}, "SK": {"S": "META"}},
                UpdateExpression="SET claimedByOrgId = :org, #status = :claimed, updatedAtMs = :now",
                ConditionExpression="attribute_not_exists(claimedByOrgId) AND #status = :open",
                ExpressionAttributeNames={"#status": "status"},
                ExpressionAttributeValues={
                    ":org": {"S": org_id},
                    ":claimed": {"S": "CLAIMED"},
                    ":open": {"S": "OPEN"},
                    ":now": {"N": str(int(time.time() * 1000))},
                },
                ReturnValues="ALL_NEW",
            )
            task_token = resp.get("Attributes", {}).get("taskToken", {}).get("S")
            if task_token:
                sfn = boto3.client("stepfunctions", region_name=os.getenv("AWS_REGION", "ap-southeast-1"))
                sfn.send_task_success(
                    taskToken=task_token,
                    output=json.dumps({"batchId": batch_id, "claimedByOrgId": org_id, "status": "CLAIMED"}),
                )
        except Exception as exc:
            if "ConditionalCheckFailedException" in str(exc):
                return _json_response(409, {"error": "This batch has already been claimed by another NGO."})
            return _json_response(500, {"error": str(exc)})

    return _json_response(
        200,
        {
            "batchId": batch_id,
            "claimedByOrgId": org_id,
            "status": "CLAIMED",
            "cedar": decision.to_dict(),
            "assessment": assessment.to_dict(),
        },
    )


def timeout_handler(event: dict[str, Any], _context: Any = None) -> dict[str, Any]:
    """Invoked by Step Functions Catch(States.Timeout) to route unclaimed food to COMPOST_BIOGAS."""
    batch_id = str(event.get("batchId", "BATCH-UNKNOWN"))
    now_ms = int(time.time() * 1000)

    table_name = os.getenv("TABLE_FOOD_BATCHES")
    if table_name and os.getenv("FOGSHIELD_USE_AWS") == "true":
        import boto3  # type: ignore

        ddb = boto3.client("dynamodb", region_name=os.getenv("AWS_REGION", "ap-southeast-1"))
        try:
            ddb.update_item(
                TableName=table_name,
                Key={"PK": {"S": f"BATCH#{batch_id}"}, "SK": {"S": "META"}},
                UpdateExpression="SET #status = :compost, verdict = :verdict, remainingSafeMinutes = :zero, updatedAtMs = :now",
                ConditionExpression="attribute_not_exists(claimedByOrgId)",
                ExpressionAttributeNames={"#status": "status"},
                ExpressionAttributeValues={
                    ":compost": {"S": "COMPOST_BIOGAS"},
                    ":verdict": {"S": "COMPOST_ONLY"},
                    ":zero": {"N": "0"},
                    ":now": {"N": str(now_ms)},
                },
            )
        except Exception:
            pass

    return {
        "batchId": batch_id,
        "status": "COMPOST_BIOGAS",
        "verdict": "COMPOST_ONLY",
        "remainingSafeMinutes": 0,
        "routedAtMs": now_ms,
        "reason": "Safety countdown expired unclaimed; auto-routed to compost / bio-gas.",
    }
