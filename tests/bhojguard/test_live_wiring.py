"""
Live AWS wiring tests for BhojGuard Lambda handlers (Step Functions waitForTaskToken,
SQS token recorder, DynamoDB conditional claims, timeout compost, Bedrock fact-checker,
and SHA-256 S3-cached Amazon Polly audio). All AWS SDK calls are mocked via sys.modules.
"""

from __future__ import annotations

import json
import sys
import types
from typing import Any

import pytest

from services.bhojguard import explainer, lambda_handler
from services.bhojguard.engine import ContainerDepth, FoodClass, evaluate_food_safety


LIVE_ENV = {
    "FOGSHIELD_USE_AWS": "true",
    "AWS_REGION": "ap-southeast-1",
    "TABLE_FOOD_BATCHES": "TestFoodBatches",
    "BHOJGUARD_STATE_MACHINE_ARN": "arn:aws:states:ap-southeast-1:123456789012:stateMachine:BhojGuard",
    "PROOF_PHOTOS_BUCKET": "test-proof-bucket",
    "BEDROCK_MODEL_ID": "amazon.nova-lite-v1:0",
    "VERIFIED_PERMISSIONS_POLICY_STORE_ID": "ps-123",
}


def _install_fake_boto3(monkeypatch: pytest.MonkeyPatch, clients: dict[str, Any]) -> list[tuple[str, dict[str, Any]]]:
    calls: list[tuple[str, dict[str, Any]]] = []

    def fake_client(service: str, region_name: str | None = None) -> Any:
        calls.append((service, {"region_name": region_name}))
        if service not in clients:
            raise RuntimeError(f"unexpected AWS service {service}")
        return clients[service]

    fake = types.SimpleNamespace(client=fake_client)
    monkeypatch.setitem(sys.modules, "boto3", fake)
    return calls


@pytest.fixture
def live_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for key, value in LIVE_ENV.items():
        monkeypatch.setenv(key, value)


def _evaluate_payload(**overrides: Any) -> dict[str, Any]:
    body = {
        "batchId": "BATCH-LIVE-01",
        "foodClass": "DAIRY_PANEER",
        "containerDepth": "SHALLOW",
        "hoursUnrefrigerated": 1.5,
        "pickupEtaMinutes": 30,
        "ambientTempC": 12.0,
    }
    body.update(overrides)
    return {"body": json.dumps(body)}


def test_evaluate_handler_persists_batch_and_starts_step_functions(live_env, monkeypatch):
    placed: list[dict[str, Any]] = []
    started: list[dict[str, Any]] = []

    class FakeDynamo:
        def put_item(self, **kwargs: Any) -> dict[str, Any]:
            placed.append(kwargs)
            return {}

    class FakeSfn:
        def start_execution(self, **kwargs: Any) -> dict[str, Any]:
            started.append(kwargs)
            return {"executionArn": "arn:aws:states:ap-southeast-1:123:execution:sm:exec-1"}

    _install_fake_boto3(
        monkeypatch,
        {"dynamodb": FakeDynamo(), "stepfunctions": FakeSfn()},
    )
    monkeypatch.setattr(
        lambda_handler,
        "explain_assessment",
        lambda _a: explainer.ExplanationResult("en", "hi", "LIVE_BEDROCK_VERIFIED", True, "ok"),
    )
    monkeypatch.setattr(
        lambda_handler,
        "synthesize_polly_audio",
        lambda text, language="en": {
            "source": "LIVE_POLLY_S3_CACHE",
            "audioUrl": "https://s3.example/presigned.mp3",
            "cacheHit": True,
        },
    )

    resp = lambda_handler.evaluate_handler(_evaluate_payload(demoTimeoutSeconds=10))
    assert resp["statusCode"] == 200
    data = json.loads(resp["body"])
    assert data["awsReceipt"]["executionArn"].endswith("exec-1")
    assert data["awsReceipt"]["bedrockSource"] == "LIVE_BEDROCK_VERIFIED"
    assert data["audio"]["en"]["audioUrl"] == "https://s3.example/presigned.mp3"

    assert len(placed) == 1
    item = placed[0]["Item"]
    assert item["PK"] == {"S": "BATCH#BATCH-LIVE-01"}
    assert item["SK"] == {"S": "META"}
    assert item["GSI1_PK"] == {"S": "STATUS#OPEN"}
    assert item["status"] == {"S": "OPEN"}
    assert item["workflowState"] == {"S": "WAITING_FOR_NGO_CLAIM"}

    assert len(started) == 1
    assert started[0]["stateMachineArn"] == LIVE_ENV["BHOJGUARD_STATE_MACHINE_ARN"]
    sfn_input = json.loads(started[0]["input"])
    assert sfn_input["batchId"] == "BATCH-LIVE-01"
    # demoTimeoutSeconds clamps to 10s waitForTaskToken timeout
    assert sfn_input["remainingSafeSeconds"] == 10
    assert len(started[0]["name"]) <= 80


def test_evaluate_handler_uses_remaining_safe_seconds_without_demo_override(live_env, monkeypatch):
    started: list[dict[str, Any]] = []

    class FakeDynamo:
        def put_item(self, **kwargs: Any) -> dict[str, Any]:
            return {}

    class FakeSfn:
        def start_execution(self, **kwargs: Any) -> dict[str, Any]:
            started.append(kwargs)
            return {"executionArn": "arn:aws:states:ap-southeast-1:123:execution:sm:exec-2"}

    _install_fake_boto3(monkeypatch, {"dynamodb": FakeDynamo(), "stepfunctions": FakeSfn()})
    monkeypatch.setattr(
        lambda_handler,
        "explain_assessment",
        lambda _a: explainer.ExplanationResult("en", "hi", "TEMPLATE_FALLBACK", True, "tpl"),
    )
    monkeypatch.setattr(lambda_handler, "synthesize_polly_audio", lambda text, language="en": {"source": "BROWSER_SPEECH_FALLBACK"})

    resp = lambda_handler.evaluate_handler(_evaluate_payload())
    assert resp["statusCode"] == 200
    sfn_input = json.loads(started[0]["input"])
    # 1.5h + 30m pickup = 120m used -> 120m safe left = 7200s
    assert sfn_input["remainingSafeSeconds"] == 7200


def test_token_recorder_stores_task_token_in_dynamodb(live_env, monkeypatch):
    updates: list[dict[str, Any]] = []

    class FakeDynamo:
        def update_item(self, **kwargs: Any) -> dict[str, Any]:
            updates.append(kwargs)
            return {}

    _install_fake_boto3(monkeypatch, {"dynamodb": FakeDynamo()})
    out = lambda_handler.token_recorder_handler(
        {
            "Records": [
                {"body": json.dumps({"batchId": "BATCH-LIVE-01", "taskToken": "tok-abc-123"})},
                {"body": json.dumps({"batchId": "", "taskToken": "ignored"})},
            ]
        }
    )
    assert out == {"recorded": 1}
    assert len(updates) == 1
    call = updates[0]
    assert call["Key"] == {"PK": {"S": "BATCH#BATCH-LIVE-01"}, "SK": {"S": "META"}}
    assert call["ExpressionAttributeValues"][":tok"] == {"S": "tok-abc-123"}
    assert "taskToken" in call["UpdateExpression"]


def _claim_payload(**overrides: Any) -> dict[str, Any]:
    body = {
        "batchId": "BATCH-LIVE-01",
        "orgId": "NGO-SEVA",
        "action": "claim",
        "recipientType": "COMMUNITY_KITCHEN",
        "foodClass": "DAIRY_PANEER",
        "containerDepth": "SHALLOW",
        "hoursUnrefrigerated": 1.0,
        "pickupEtaMinutes": 30,
        "ambientTempC": 12.0,
    }
    body.update(overrides)
    return {"body": json.dumps(body)}


def test_claim_handler_conditional_claim_and_send_task_success(live_env, monkeypatch):
    updates: list[dict[str, Any]] = []
    signaled: list[dict[str, Any]] = []

    class FakeDynamo:
        def update_item(self, **kwargs: Any) -> dict[str, Any]:
            updates.append(kwargs)
            return {"Attributes": {"taskToken": {"S": "tok-abc-123"}}}

    class FakeSfn:
        def send_task_success(self, **kwargs: Any) -> dict[str, Any]:
            signaled.append(kwargs)
            return {}

    _install_fake_boto3(monkeypatch, {"dynamodb": FakeDynamo(), "stepfunctions": FakeSfn()})
    resp = lambda_handler.claim_handler(_claim_payload())
    assert resp["statusCode"] == 200
    data = json.loads(resp["body"])
    assert data["status"] == "CLAIMED"
    assert data["cedar"]["decision"] == "ALLOW"
    assert data["awsReceipt"]["sfnTaskSuccessSent"] is True

    assert len(updates) == 1
    cond = updates[0]["ConditionExpression"]
    assert cond == "attribute_not_exists(claimedByOrgId) AND #status = :open"
    assert updates[0]["ExpressionAttributeValues"][":open"] == {"S": "OPEN"}
    assert updates[0]["ExpressionAttributeValues"][":org"] == {"S": "NGO-SEVA"}
    assert updates[0]["ReturnValues"] == "ALL_NEW"

    assert len(signaled) == 1
    assert signaled[0]["taskToken"] == "tok-abc-123"
    out = json.loads(signaled[0]["output"])
    assert out == {"batchId": "BATCH-LIVE-01", "claimedByOrgId": "NGO-SEVA", "status": "CLAIMED"}


def test_claim_handler_returns_409_on_conditional_check_failure(live_env, monkeypatch):
    signaled: list[dict[str, Any]] = []

    class FakeDynamo:
        def update_item(self, **kwargs: Any) -> dict[str, Any]:
            raise Exception("An error occurred (ConditionalCheckFailedException) when calling UpdateItem")

    class FakeSfn:
        def send_task_success(self, **kwargs: Any) -> dict[str, Any]:
            signaled.append(kwargs)
            return {}

    _install_fake_boto3(monkeypatch, {"dynamodb": FakeDynamo(), "stepfunctions": FakeSfn()})
    resp = lambda_handler.claim_handler(_claim_payload())
    assert resp["statusCode"] == 409
    data = json.loads(resp["body"])
    assert "ConditionalCheckFailedException" in data["error"]
    assert signaled == []


def test_claim_handler_blocks_expired_batch_before_dynamodb(live_env, monkeypatch):
    _install_fake_boto3(monkeypatch, {})
    resp = lambda_handler.claim_handler(_claim_payload(hoursUnrefrigerated=4.5, action="donate"))
    assert resp["statusCode"] == 403
    data = json.loads(resp["body"])
    assert data["cedar"]["decision"] == "DENY"
    assert "forbid-donate-expired-batch" in data["cedar"]["determining_policies"]


def test_get_batch_handler_reads_status_from_dynamodb(live_env, monkeypatch):
    gets: list[dict[str, Any]] = []

    class FakeDynamo:
        def get_item(self, **kwargs: Any) -> dict[str, Any]:
            gets.append(kwargs)
            if kwargs["Key"]["PK"]["S"] == "BATCH#MISSING":
                return {}
            return {
                "Item": {
                    "PK": {"S": "BATCH#BATCH-LIVE-01"},
                    "SK": {"S": "META"},
                    "status": {"S": "COMPOST_BIOGAS"},
                    "verdict": {"S": "COMPOST_ONLY"},
                    "remainingSafeMinutes": {"N": "0"},
                    "workflowState": {"S": "TIMED_OUT_TO_COMPOST"},
                    "updatedAtMs": {"N": "1766000000000"},
                    "taskToken": {"S": "tok-should-not-leak"},
                }
            }

    _install_fake_boto3(monkeypatch, {"dynamodb": FakeDynamo()})
    resp = lambda_handler.get_batch_handler({"pathParameters": {"batchId": "BATCH-LIVE-01"}})
    assert resp["statusCode"] == 200
    data = json.loads(resp["body"])
    assert data["found"] is True
    assert data["status"] == "COMPOST_BIOGAS"
    assert data["verdict"] == "COMPOST_ONLY"
    assert data["remainingSafeMinutes"] == 0
    assert data["hasTaskToken"] is True
    assert "taskToken" not in json.dumps({k: v for k, v in data.items() if k != "hasTaskToken"})
    assert gets[0]["ConsistentRead"] is True


def test_get_batch_handler_returns_404_for_unknown_batch(live_env, monkeypatch):
    class FakeDynamo:
        def get_item(self, **kwargs: Any) -> dict[str, Any]:
            return {}

    _install_fake_boto3(monkeypatch, {"dynamodb": FakeDynamo()})
    resp = lambda_handler.get_batch_handler({"pathParameters": {"batchId": "NO-SUCH-BATCH"}})
    assert resp["statusCode"] == 404
    data = json.loads(resp["body"])
    assert data["found"] is False


def test_timeout_handler_conditional_atomic_compost_update(live_env, monkeypatch):
    updates: list[dict[str, Any]] = []

    class FakeDynamo:
        def update_item(self, **kwargs: Any) -> dict[str, Any]:
            updates.append(kwargs)
            return {}

    _install_fake_boto3(monkeypatch, {"dynamodb": FakeDynamo()})
    out = lambda_handler.timeout_handler({"batchId": "BATCH-LIVE-01"})
    assert out["status"] == "COMPOST_BIOGAS"
    assert out["verdict"] == "COMPOST_ONLY"
    assert out["remainingSafeMinutes"] == 0

    assert len(updates) == 1
    call = updates[0]
    assert call["ConditionExpression"] == "attribute_not_exists(claimedByOrgId)"
    assert call["ExpressionAttributeValues"][":compost"] == {"S": "COMPOST_BIOGAS"}
    assert call["ExpressionAttributeValues"][":gsiPk"] == {"S": "STATUS#COMPOST_BIOGAS"}


def test_timeout_handler_survives_conditional_failure_when_already_claimed(live_env, monkeypatch):
    class FakeDynamo:
        def update_item(self, **kwargs: Any) -> dict[str, Any]:
            raise Exception("ConditionalCheckFailedException")

    _install_fake_boto3(monkeypatch, {"dynamodb": FakeDynamo()})
    out = lambda_handler.timeout_handler({"batchId": "BATCH-CLAIMED"})
    # Timeout handler must not crash the Catch path; DB row stays claimed.
    assert out["batchId"] == "BATCH-CLAIMED"


def test_polly_audio_caches_mp3_in_s3_by_sha256(live_env, monkeypatch):
    synthesize_calls: list[dict[str, Any]] = []
    put_calls: list[dict[str, Any]] = []
    head_calls: list[dict[str, Any]] = []
    cached_keys: set[str] = set()

    class FakeS3:
        def head_object(self, **kwargs: Any) -> dict[str, Any]:
            head_calls.append(kwargs)
            if kwargs["Key"] in cached_keys:
                return {"ContentLength": 123}
            raise Exception("404 Not Found")

        def put_object(self, **kwargs: Any) -> dict[str, Any]:
            put_calls.append(kwargs)
            cached_keys.add(kwargs["Key"])
            return {}

        def generate_presigned_url(self, op: str, Params: dict[str, Any], ExpiresIn: int) -> str:
            return f"https://{Params['Bucket']}.s3.example/{Params['Key']}?X-Amz-Expires={ExpiresIn}"

    class FakePolly:
        def synthesize_speech(self, **kwargs: Any) -> dict[str, Any]:
            synthesize_calls.append(kwargs)
            return {"AudioStream": types.SimpleNamespace(read=lambda: b"ID3-fake-mp3")}

    _install_fake_boto3(monkeypatch, {"s3": FakeS3(), "polly": FakePolly()})

    first = explainer.synthesize_polly_audio("Paneer has 120 safe minutes left.", language="en")
    assert first["source"] == "LIVE_POLLY"
    assert first["cacheHit"] is False
    assert first["voiceId"] == "Kajal"
    assert first["audioUrl"].startswith("https://test-proof-bucket.s3.example/polly-cache/kajal-")
    assert len(synthesize_calls) == 1
    assert synthesize_calls[0]["Engine"] == "neural"
    assert len(put_calls) == 1
    assert put_calls[0]["ContentType"] == "audio/mpeg"

    second = explainer.synthesize_polly_audio("Paneer has 120 safe minutes left.", language="en")
    assert second["source"] == "LIVE_POLLY_S3_CACHE"
    assert second["cacheHit"] is True
    # SHA-256 content hash key materialized once; second call served from S3 cache.
    assert len(synthesize_calls) == 1
    assert len(put_calls) == 1
    assert len(head_calls) == 2

    hindi = explainer.synthesize_polly_audio("नमस्ते", language="hi")
    assert hindi["voiceId"] == "Aditi"
    assert hindi["languageCode"] == "hi-IN"
    assert synthesize_calls[1]["Engine"] == "standard"
    assert "/polly-cache/aditi-" in hindi["audioUrl"]


def test_bedrock_converse_grounded_explanation_passes_fact_check(live_env, monkeypatch):
    converse_calls: list[dict[str, Any]] = []

    class FakeBedrockRuntime:
        def converse(self, **kwargs: Any) -> dict[str, Any]:
            converse_calls.append(kwargs)
            text = json.dumps(
                {
                    "english": "Paneer at 12°C for 1.5 hours still has 120 safe minutes after a 30-minute pickup.",
                    "hindi": "12°C पर 1.5 घंटे बाद 30 मिनट की पिकअप के बाद 120 सुरक्षित मिनट बचे हैं।",
                }
            )
            return {"output": {"message": {"content": [{"text": text}]}}}

    _install_fake_boto3(monkeypatch, {"bedrock-runtime": FakeBedrockRuntime()})
    assessment = evaluate_food_safety(FoodClass.DAIRY_PANEER, ContainerDepth.SHALLOW, 1.5, 30, 12.0)
    exp = explainer.explain_assessment(assessment)
    assert exp.source == "LIVE_BEDROCK_VERIFIED"
    assert exp.fact_check_passed is True
    assert "120 safe minutes" in exp.english
    assert len(converse_calls) == 1
    assert converse_calls[0]["modelId"] == "amazon.nova-lite-v1:0"


def test_bedrock_converse_hallucinated_number_falls_back_to_template(live_env, monkeypatch):
    class FakeBedrockRuntime:
        def converse(self, **kwargs: Any) -> dict[str, Any]:
            text = json.dumps(
                {
                    "english": "Paneer at 12°C still has 999 safe minutes!",
                    "hindi": "अभी 999 सुरक्षित मिनट बचे हैं!",
                }
            )
            return {"output": {"message": {"content": [{"text": text}]}}}

    _install_fake_boto3(monkeypatch, {"bedrock-runtime": FakeBedrockRuntime()})
    assessment = evaluate_food_safety(FoodClass.DAIRY_PANEER, ContainerDepth.SHALLOW, 1.5, 30, 12.0)
    exp = explainer.explain_assessment(assessment)
    assert exp.source == "TEMPLATE_FALLBACK"
    assert exp.fact_check_passed is False
    assert "999" in exp.fact_check_note
