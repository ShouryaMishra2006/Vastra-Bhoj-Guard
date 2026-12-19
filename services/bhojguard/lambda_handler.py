"""
AWS Lambda handlers for BhojGuard (full live Step Functions + AVP + DynamoDB + Polly loop):
  - evaluate_handler: evaluates food safety, persists batch in FoodBatchesTable,
      starts Step Functions waitForTaskToken (exact remainingSafeSeconds or demoTimeoutSeconds),
      and returns EN/HI verified summary + S3-cached Polly MP3 URLs + executionArn.
  - token_recorder_handler: SQS consumer on BhojGuardClaimQueue that stores the
      Step Functions taskToken onto FoodBatchesTable so claim_handler can SendTaskSuccess.
  - claim_handler: evaluates live Amazon Verified Permissions Cedar policies, executes
      DynamoDB conditional claim (attribute_not_exists(claimedByOrgId) AND #status = :open),
      and calls Step Functions SendTaskSuccess(taskToken=...).
  - timeout_handler: invoked by Step Functions Catch(States.Timeout) to atomically
      route unclaimed batches to COMPOST_BIOGAS.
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
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
        },
        "body": json.dumps(payload),
    }


def evaluate_handler(event: dict[str, Any], _context: Any = None) -> dict[str, Any]:
    started_ms = int(time.time() * 1000)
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
    audio_en = synthesize_polly_audio(explanation.english, language="en")
    audio_hi = synthesize_polly_audio(explanation.hindi, language="hi")

    execution_arn: str | None = None
    region = os.getenv("AWS_REGION", "ap-southeast-1")
    table_name = os.getenv("TABLE_FOOD_BATCHES")
    sm_arn = os.getenv("BHOJGUARD_STATE_MACHINE_ARN")
    demo_timeout_sec = body.get("demoTimeoutSeconds")

    if os.getenv("FOGSHIELD_USE_AWS") == "true":
        import boto3  # type: ignore

        now_ms = int(time.time() * 1000)
        status = "OPEN" if assessment.verdict == "DONATE_TIER_A" else assessment.recommended_route
        workflow_state = "WAITING_FOR_NGO_CLAIM" if status == "OPEN" else "DIRECT_COMPOST"

        if table_name:
            ddb = boto3.client("dynamodb", region_name=region)
            ddb.put_item(
                TableName=table_name,
                Item={
                    "PK": {"S": f"BATCH#{batch_id}"},
                    "SK": {"S": "META"},
                    "GSI1_PK": {"S": f"STATUS#{status}"},
                    "GSI1_SK": {"S": f"{str(now_ms).zfill(14)}#{batch_id}"},
                    "batchId": {"S": batch_id},
                    "status": {"S": status},
                    "verdict": {"S": assessment.verdict},
                    "remainingSafeMinutes": {"N": str(assessment.remaining_safe_minutes)},
                    "foodClass": {"S": assessment.food_class},
                    "workflowState": {"S": workflow_state},
                    "updatedAtMs": {"N": str(now_ms)},
                },
            )

        # Start Step Functions waitForTaskToken when batch is OPEN (or explicit demo timeout requested)
        if sm_arn and (status == "OPEN" or demo_timeout_sec):
            timeout_seconds = (
                max(5, min(60, int(demo_timeout_sec)))
                if demo_timeout_sec
                else max(60, int(assessment.timeout_seconds))
            )
            try:
                sfn = boto3.client("stepfunctions", region_name=region)
                exec_resp = sfn.start_execution(
                    stateMachineArn=sm_arn,
                    name=f"{batch_id}-{uuid.uuid4().hex[:8]}"[:80],
                    input=json.dumps(
                        {
                            "batchId": batch_id,
                            "foodClass": assessment.food_class,
                            "remainingSafeMinutes": assessment.remaining_safe_minutes,
                            "remainingSafeSeconds": timeout_seconds,
                        }
                    ),
                )
                execution_arn = exec_resp.get("executionArn")
            except Exception:
                execution_arn = None

    latency_ms = max(1, int(time.time() * 1000) - started_ms)
    return _json_response(
        200,
        {
            "batchId": batch_id,
            "assessment": assessment.to_dict(),
            "explanation": explanation.to_dict(),
            "audio": {"en": audio_en, "hi": audio_hi},
            "awsReceipt": {
                "region": region,
                "executionArn": execution_arn,
                "bedrockSource": explanation.source,
                "factCheckPassed": explanation.fact_check_passed,
                "pollyEnSource": audio_en.get("source"),
                "pollyHiSource": audio_hi.get("source"),
                "latencyMs": latency_ms,
            },
        },
    )


def token_recorder_handler(event: dict[str, Any], _context: Any = None) -> dict[str, Any]:
    """
    SQS consumer for BhojGuardClaimQueue.
    Persists Step Functions waitForTaskToken onto FoodBatchesTable so claim_handler can SendTaskSuccess.
    """
    table_name = os.getenv("TABLE_FOOD_BATCHES")
    region = os.getenv("AWS_REGION", "ap-southeast-1")
    recorded = 0
    if not table_name:
        return {"recorded": 0}

    import boto3  # type: ignore

    ddb = boto3.client("dynamodb", region_name=region)
    for rec in event.get("Records", []):
        payload = json.loads(rec.get("body") or "{}")
        batch_id = payload.get("batchId")
        task_token = payload.get("taskToken")
        if batch_id and task_token:
            ddb.update_item(
                TableName=table_name,
                Key={"PK": {"S": f"BATCH#{batch_id}"}, "SK": {"S": "META"}},
                UpdateExpression="SET taskToken = :tok, workflowState = :wf, updatedAtMs = :now",
                ExpressionAttributeValues={
                    ":tok": {"S": str(task_token)},
                    ":wf": {"S": "WAITING_FOR_NGO_CLAIM"},
                    ":now": {"N": str(int(time.time() * 1000))},
                },
            )
            recorded += 1
    return {"recorded": recorded}


def claim_handler(event: dict[str, Any], _context: Any = None) -> dict[str, Any]:
    started_ms = int(time.time() * 1000)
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
    region = os.getenv("AWS_REGION", "ap-southeast-1")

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
    latency_ms = max(1, int(time.time() * 1000) - started_ms)

    if decision.decision != "ALLOW":
        return _json_response(
            403,
            {
                "batchId": batch_id,
                "cedar": decision.to_dict(),
                "assessment": assessment.to_dict(),
                "awsReceipt": {
                    "region": region,
                    "avpSource": decision.source,
                    "decision": decision.decision,
                    "latencyMs": latency_ms,
                },
            },
        )

    table_name = os.getenv("TABLE_FOOD_BATCHES")
    sfn_signaled = False
    if table_name and os.getenv("FOGSHIELD_USE_AWS") == "true" and action == "claim":
        import boto3  # type: ignore

        ddb = boto3.client("dynamodb", region_name=region)
        now_ms = int(time.time() * 1000)
        try:
            resp = ddb.update_item(
                TableName=table_name,
                Key={"PK": {"S": f"BATCH#{batch_id}"}, "SK": {"S": "META"}},
                UpdateExpression="SET claimedByOrgId = :org, #status = :claimed, workflowState = :wf, GSI1_PK = :gsiPk, GSI1_SK = :gsiSk, updatedAtMs = :now",
                ConditionExpression="attribute_not_exists(claimedByOrgId) AND #status = :open",
                ExpressionAttributeNames={"#status": "status"},
                ExpressionAttributeValues={
                    ":org": {"S": org_id},
                    ":claimed": {"S": "CLAIMED"},
                    ":open": {"S": "OPEN"},
                    ":wf": {"S": "NGO_CLAIM_COMPLETED"},
                    ":gsiPk": {"S": "STATUS#CLAIMED"},
                    ":gsiSk": {"S": f"{str(now_ms).zfill(14)}#{batch_id}"},
                    ":now": {"N": str(now_ms)},
                },
                ReturnValues="ALL_NEW",
            )
            task_token = resp.get("Attributes", {}).get("taskToken", {}).get("S")
            if task_token:
                sfn = boto3.client("stepfunctions", region_name=region)
                sfn.send_task_success(
                    taskToken=task_token,
                    output=json.dumps({"batchId": batch_id, "claimedByOrgId": org_id, "status": "CLAIMED"}),
                )
                sfn_signaled = True
        except Exception as exc:
            if "ConditionalCheckFailedException" in str(exc):
                return _json_response(
                    409,
                    {"error": "This batch has already been claimed by another NGO (DynamoDB ConditionalCheckFailedException)."},
                )
            return _json_response(500, {"error": str(exc)})

    return _json_response(
        200,
        {
            "batchId": batch_id,
            "claimedByOrgId": org_id,
            "status": "CLAIMED",
            "cedar": decision.to_dict(),
            "assessment": assessment.to_dict(),
            "awsReceipt": {
                "region": region,
                "avpSource": decision.source,
                "decision": decision.decision,
                "sfnTaskSuccessSent": sfn_signaled,
                "latencyMs": max(1, int(time.time() * 1000) - started_ms),
            },
        },
    )


def _ddb_attr(item: dict[str, Any], key: str) -> Any:
    attr = item.get(key)
    if not isinstance(attr, dict):
        return None
    if "S" in attr:
        return attr["S"]
    if "N" in attr:
        return float(attr["N"]) if "." in attr["N"] else int(attr["N"])
    if "BOOL" in attr:
        return bool(attr["BOOL"])
    return None


def get_batch_handler(event: dict[str, Any], _context: Any = None) -> dict[str, Any]:
    """
    GET /bhojguard/batch/{batchId}: reads live status from FoodBatchesTable
    (OPEN -> CLAIMED / COMPOST_BIOGAS / CONTROLLED_REHEAT) for the frontend receipt strip.
    """
    path_params = event.get("pathParameters") or {}
    batch_id = str(path_params.get("batchId") or event.get("batchId") or "").strip()
    if not batch_id:
        return _json_response(400, {"error": "batchId path parameter is required."})

    region = os.getenv("AWS_REGION", "ap-southeast-1")
    table_name = os.getenv("TABLE_FOOD_BATCHES")
    if not table_name or os.getenv("FOGSHIELD_USE_AWS") != "true":
        return _json_response(
            200,
            {
                "batchId": batch_id,
                "found": False,
                "awsReceipt": {"region": region, "source": "LOCAL_FALLBACK"},
            },
        )

    import boto3  # type: ignore

    ddb = boto3.client("dynamodb", region_name=region)
    try:
        resp = ddb.get_item(
            TableName=table_name,
            Key={"PK": {"S": f"BATCH#{batch_id}"}, "SK": {"S": "META"}},
            ConsistentRead=True,
        )
    except Exception as exc:
        return _json_response(500, {"error": str(exc)})

    item = resp.get("Item")
    if not item:
        return _json_response(
            404,
            {
                "batchId": batch_id,
                "found": False,
                "error": f"Food batch {batch_id} not found in {table_name}.",
                "awsReceipt": {"region": region, "source": "LIVE_DYNAMODB"},
            },
        )

    return _json_response(
        200,
        {
            "batchId": batch_id,
            "found": True,
            "status": _ddb_attr(item, "status"),
            "verdict": _ddb_attr(item, "verdict"),
            "remainingSafeMinutes": _ddb_attr(item, "remainingSafeMinutes"),
            "workflowState": _ddb_attr(item, "workflowState"),
            "claimedByOrgId": _ddb_attr(item, "claimedByOrgId"),
            "updatedAtMs": _ddb_attr(item, "updatedAtMs"),
            "hasTaskToken": bool(_ddb_attr(item, "taskToken")),
            "awsReceipt": {
                "region": region,
                "source": "LIVE_DYNAMODB",
                "tableName": table_name,
            },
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
                UpdateExpression="SET #status = :compost, verdict = :verdict, remainingSafeMinutes = :zero, workflowState = :wf, GSI1_PK = :gsiPk, GSI1_SK = :gsiSk, updatedAtMs = :now",
                ConditionExpression="attribute_not_exists(claimedByOrgId)",
                ExpressionAttributeNames={"#status": "status"},
                ExpressionAttributeValues={
                    ":compost": {"S": "COMPOST_BIOGAS"},
                    ":verdict": {"S": "COMPOST_ONLY"},
                    ":zero": {"N": "0"},
                    ":wf": {"S": "TIMED_OUT_TO_COMPOST"},
                    ":gsiPk": {"S": "STATUS#COMPOST_BIOGAS"},
                    ":gsiSk": {"S": f"{str(now_ms).zfill(14)}#{batch_id}"},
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
