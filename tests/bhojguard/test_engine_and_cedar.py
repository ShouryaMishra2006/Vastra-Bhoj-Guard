"""
100+ boundary unit tests for BhojGuard FSSAI/FDA Danger Zone engine,
all 4 Cedar authorization policies, EN/HI numeric fact-checker, and Lambda handlers.
"""

from __future__ import annotations

import json
from pathlib import Path
import pytest

from services.bhojguard.cedar_eval import CedarRequest, evaluate_bhojguard_policy
from services.bhojguard.engine import (
    ContainerDepth,
    FoodClass,
    FoodVerdict,
    evaluate_food_safety,
    temperature_risk_multiplier,
)
from services.bhojguard.explainer import (
    explain_assessment,
    synthesize_polly_audio,
    verify_numeric_fidelity,
)
from services.bhojguard.lambda_handler import (
    claim_handler,
    evaluate_handler,
    timeout_handler,
)


# ---------------------------------------------------------------------------
# 1. Temperature Danger Zone Multiplier Boundaries (17 cases)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "temp_c,expected_mult,expected_in_dz",
    [
        (-15.0, 0.25, False),
        (0.0, 0.25, False),
        (3.5, 0.25, False),
        (3.99, 0.25, False),
        (4.0, 1.00, True),
        (4.01, 1.00, True),
        (8.0, 1.00, True),
        (12.0, 1.00, True),
        (15.0, 1.00, True),
        (15.01, 1.25, True),
        (20.0, 1.25, True),
        (25.0, 1.25, True),
        (25.01, 1.60, True),
        (37.0, 1.60, True),
        (45.0, 1.60, True),
        (45.01, 1.30, True),
        (60.0, 1.30, True),
        (60.01, 0.35, False),
        (75.0, 0.35, False),
    ],
)
def test_temperature_danger_zone_boundaries(temp_c: float, expected_mult: float, expected_in_dz: bool):
    assert temperature_risk_multiplier(temp_c) == expected_mult
    res = evaluate_food_safety(FoodClass.DAIRY_PANEER, ContainerDepth.SHALLOW, 1.0, 20, temp_c)
    assert res.in_danger_zone is expected_in_dz
    assert res.temperature_multiplier == expected_mult


# ---------------------------------------------------------------------------
# 2. Paneer Buffet Slider Progression (1.5h -> 4.5h) & Depth Matrix (24 cases)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "hours,depth,eta,temp_c,expected_verdict",
    [
        (0.5, ContainerDepth.SHALLOW, 20, 12.0, FoodVerdict.DONATE_TIER_A.value),
        (1.0, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.DONATE_TIER_A.value),
        (1.5, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.DONATE_TIER_A.value),
        (1.5, ContainerDepth.MEDIUM, 30, 12.0, FoodVerdict.DONATE_TIER_A.value),
        (1.5, ContainerDepth.DEEP, 30, 12.0, FoodVerdict.DONATE_TIER_A.value),
        (2.0, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.DONATE_TIER_A.value),
        (2.5, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.DONATE_TIER_A.value),
        (2.75, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.DONATE_TIER_A.value),
        (3.0, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.REHEAT_ONLY.value),
        (3.25, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.REHEAT_ONLY.value),
        (3.4, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.REHEAT_ONLY.value),
        (3.5, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.COMPOST_ONLY.value),
        (4.0, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.COMPOST_ONLY.value),
        (4.5, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.COMPOST_ONLY.value),
        (4.5, ContainerDepth.MEDIUM, 30, 12.0, FoodVerdict.COMPOST_ONLY.value),
        (4.5, ContainerDepth.DEEP, 30, 12.0, FoodVerdict.COMPOST_ONLY.value),
        (6.0, ContainerDepth.SHALLOW, 15, 10.0, FoodVerdict.COMPOST_ONLY.value),
        (1.8, ContainerDepth.DEEP, 30, 20.0, FoodVerdict.REHEAT_ONLY.value),
        (2.0, ContainerDepth.DEEP, 30, 20.0, FoodVerdict.COMPOST_ONLY.value),
        (2.5, ContainerDepth.DEEP, 30, 20.0, FoodVerdict.COMPOST_ONLY.value),
        (2.0, ContainerDepth.SHALLOW, 30, 30.0, FoodVerdict.COMPOST_ONLY.value),
        (1.0, ContainerDepth.SHALLOW, 20, 30.0, FoodVerdict.DONATE_TIER_A.value),
        (4.5, ContainerDepth.SHALLOW, 20, 2.0, FoodVerdict.DONATE_TIER_A.value),
        (4.5, ContainerDepth.DEEP, 20, 3.0, FoodVerdict.DONATE_TIER_A.value),
        (4.5, ContainerDepth.SHALLOW, 20, 65.0, FoodVerdict.DONATE_TIER_A.value),
    ],
)
def test_paneer_exposure_matrix(
    hours: float, depth: ContainerDepth, eta: int, temp_c: float, expected_verdict: str
):
    res = evaluate_food_safety(FoodClass.DAIRY_PANEER, depth, hours, eta, temp_c)
    assert res.verdict == expected_verdict
    assert res.bacillus_cereus_toxin_risk is False
    assert res.reheat_blocked is False
    if expected_verdict == FoodVerdict.COMPOST_ONLY.value:
        assert res.remaining_safe_minutes == 0
        assert res.recommended_route == "COMPOST_BIOGAS"


# ---------------------------------------------------------------------------
# 3. Cooked Rice Bacillus cereus Heat-Stable Toxin Guard (18 cases)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "hours,depth,eta,temp_c,expected_verdict,expected_toxin",
    [
        (0.5, ContainerDepth.SHALLOW, 20, 12.0, FoodVerdict.DONATE_TIER_A.value, False),
        (1.0, ContainerDepth.SHALLOW, 25, 12.0, FoodVerdict.DONATE_TIER_A.value, False),
        (1.5, ContainerDepth.SHALLOW, 25, 12.0, FoodVerdict.DONATE_TIER_A.value, False),
        (1.5, ContainerDepth.DEEP, 20, 12.0, FoodVerdict.COMPOST_ONLY.value, True),
        (2.0, ContainerDepth.SHALLOW, 15, 12.0, FoodVerdict.COMPOST_ONLY.value, True),
        (2.0, ContainerDepth.SHALLOW, 15, 5.0, FoodVerdict.COMPOST_ONLY.value, True),
        (2.0, ContainerDepth.MEDIUM, 20, 14.0, FoodVerdict.COMPOST_ONLY.value, True),
        (2.5, ContainerDepth.SHALLOW, 20, 10.0, FoodVerdict.COMPOST_ONLY.value, True),
        (3.0, ContainerDepth.DEEP, 15, 18.0, FoodVerdict.COMPOST_ONLY.value, True),
        (4.0, ContainerDepth.SHALLOW, 10, 12.0, FoodVerdict.COMPOST_ONLY.value, True),
        (1.5, ContainerDepth.SHALLOW, 30, 22.0, FoodVerdict.COMPOST_ONLY.value, True),
        (1.25, ContainerDepth.SHALLOW, 20, 30.0, FoodVerdict.COMPOST_ONLY.value, True),
        (1.0, ContainerDepth.SHALLOW, 90, 12.0, FoodVerdict.COMPOST_ONLY.value, True),
        (1.75, ContainerDepth.MEDIUM, 15, 12.0, FoodVerdict.COMPOST_ONLY.value, True),
        (2.0, ContainerDepth.SHALLOW, 15, 60.0, FoodVerdict.COMPOST_ONLY.value, True),
        (2.0, ContainerDepth.SHALLOW, 15, 2.0, FoodVerdict.DONATE_TIER_A.value, False),
        (3.0, ContainerDepth.SHALLOW, 15, 1.0, FoodVerdict.DONATE_TIER_A.value, False),
        (2.0, ContainerDepth.SHALLOW, 15, 65.0, FoodVerdict.DONATE_TIER_A.value, False),
    ],
)
def test_cooked_rice_bacillus_cereus_guard(
    hours: float,
    depth: ContainerDepth,
    eta: int,
    temp_c: float,
    expected_verdict: str,
    expected_toxin: bool,
):
    res = evaluate_food_safety(FoodClass.COOKED_RICE, depth, hours, eta, temp_c)
    assert res.verdict == expected_verdict
    # Cooked rice must NEVER return REHEAT_ONLY
    assert res.verdict != FoodVerdict.REHEAT_ONLY.value
    assert res.bacillus_cereus_toxin_risk is expected_toxin
    if expected_verdict == FoodVerdict.COMPOST_ONLY.value:
        assert res.reheat_blocked is True
        assert res.remaining_safe_minutes == 0


# ---------------------------------------------------------------------------
# 4. Dry Mithai Low-Water-Activity Matrix (10 cases)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "hours,depth,eta,temp_c,expected_verdict",
    [
        (1.0, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.DONATE_TIER_A.value),
        (4.0, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.DONATE_TIER_A.value),
        (6.0, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.DONATE_TIER_A.value),
        (6.5, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.DONATE_TIER_A.value),
        (7.0, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.REHEAT_ONLY.value),
        (7.4, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.REHEAT_ONLY.value),
        (8.0, ContainerDepth.SHALLOW, 30, 12.0, FoodVerdict.COMPOST_ONLY.value),
        (5.5, ContainerDepth.DEEP, 30, 18.0, FoodVerdict.COMPOST_ONLY.value),
        (10.0, ContainerDepth.SHALLOW, 20, 2.0, FoodVerdict.DONATE_TIER_A.value),
        (9.0, ContainerDepth.MEDIUM, 45, 22.0, FoodVerdict.COMPOST_ONLY.value),
    ],
)
def test_dry_mithai_matrix(
    hours: float, depth: ContainerDepth, eta: int, temp_c: float, expected_verdict: str
):
    res = evaluate_food_safety(FoodClass.DRY_MITHAI, depth, hours, eta, temp_c)
    assert res.verdict == expected_verdict


# ---------------------------------------------------------------------------
# 5. Input Validation Boundaries (10 cases)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "food_class,depth,hours,eta,temp_c",
    [
        ("INVALID_FOOD", "SHALLOW", 1.0, 20, 12.0),
        ("DAIRY_PANEER", "ULTRA_DEEP", 1.0, 20, 12.0),
        ("DAIRY_PANEER", "SHALLOW", -0.1, 20, 12.0),
        ("DAIRY_PANEER", "SHALLOW", 72.1, 20, 12.0),
        ("DAIRY_PANEER", "SHALLOW", 1.0, -1, 12.0),
        ("DAIRY_PANEER", "SHALLOW", 1.0, 1441, 12.0),
        ("DAIRY_PANEER", "SHALLOW", 1.0, 20, -40.1),
        ("DAIRY_PANEER", "SHALLOW", 1.0, 20, 120.1),
        ("COOKED_RICE", "MEDIUM", -5.0, 10, 15.0),
        ("DRY_MITHAI", "DEEP", 2.0, -30, 10.0),
    ],
)
def test_invalid_inputs_raise_value_error(
    food_class: str, depth: str, hours: float, eta: int, temp_c: float
):
    with pytest.raises(ValueError):
        evaluate_food_safety(food_class, depth, hours, eta, temp_c)


# ---------------------------------------------------------------------------
# 6. Cedar Policy 1: forbid-donate-expired-batch (8 cases)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "action,hours,expected_decision,expected_policy",
    [
        ("donate", 4.5, "DENY", "forbid-donate-expired-batch"),
        ("claim", 4.5, "DENY", "forbid-donate-expired-batch"),
        ("donate", 4.0, "DENY", "forbid-donate-expired-batch"),
        ("claim", 4.0, "DENY", "forbid-donate-expired-batch"),
        ("compost", 4.5, "ALLOW", "permit-safe-food-actions"),
        ("compost", 6.0, "ALLOW", "permit-safe-food-actions"),
        ("donate", 1.5, "ALLOW", "permit-safe-food-actions"),
        ("claim", 1.5, "ALLOW", "permit-safe-food-actions"),
    ],
)
def test_cedar_policy_1_forbid_donate_expired_batch(
    action: str, hours: float, expected_decision: str, expected_policy: str
):
    assessment = evaluate_food_safety(FoodClass.DAIRY_PANEER, ContainerDepth.SHALLOW, hours, 30, 12.0)
    decision = evaluate_bhojguard_policy(
        CedarRequest(
            principal_id="ngo-gorakhpur-1",
            action=action,
            batch_id="BATCH-PANEER-01",
            assessment=assessment,
            recipient_type="COMMUNITY_KITCHEN",
            pickup_eta_minutes=30,
        )
    )
    assert decision.decision == expected_decision
    assert expected_policy in decision.determining_policies


# ---------------------------------------------------------------------------
# 7. Cedar Policy 2: forbid-reheat-risky-rice (8 cases)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "food_class,hours,temp_c,expected_decision,expected_policy",
    [
        (FoodClass.COOKED_RICE, 2.0, 12.0, "DENY", "forbid-reheat-risky-rice"),
        (FoodClass.COOKED_RICE, 2.5, 10.0, "DENY", "forbid-reheat-risky-rice"),
        (FoodClass.COOKED_RICE, 3.0, 18.0, "DENY", "forbid-reheat-risky-rice"),
        (FoodClass.COOKED_RICE, 4.0, 8.0, "DENY", "forbid-reheat-risky-rice"),
        (FoodClass.COOKED_RICE, 1.5, 22.0, "DENY", "forbid-reheat-risky-rice"),
        (FoodClass.COOKED_RICE, 0.5, 12.0, "ALLOW", "permit-safe-food-actions"),
        (FoodClass.DAIRY_PANEER, 3.0, 12.0, "ALLOW", "permit-safe-food-actions"),
        (FoodClass.DRY_MITHAI, 7.0, 12.0, "ALLOW", "permit-safe-food-actions"),
    ],
)
def test_cedar_policy_2_forbid_reheat_risky_rice(
    food_class: FoodClass, hours: float, temp_c: float, expected_decision: str, expected_policy: str
):
    assessment = evaluate_food_safety(food_class, ContainerDepth.SHALLOW, hours, 25, temp_c)
    decision = evaluate_bhojguard_policy(
        CedarRequest(
            principal_id="caterer-01",
            action="reheat",
            batch_id="BATCH-RICE-01",
            assessment=assessment,
        )
    )
    assert decision.decision == expected_decision
    assert expected_policy in decision.determining_policies


# ---------------------------------------------------------------------------
# 8. Cedar Policy 3: forbid-borderline-to-vulnerable-shelter (8 cases)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "hours,recipient_type,action,expected_decision,expected_policy",
    [
        (3.0, "ELDER_HOME", "donate", "DENY", "forbid-borderline-to-vulnerable-shelter"),
        (3.0, "ORPHANAGE", "donate", "DENY", "forbid-borderline-to-vulnerable-shelter"),
        (3.0, "ELDER_HOME", "claim", "DENY", "forbid-borderline-to-vulnerable-shelter"),
        (3.0, "ORPHANAGE", "claim", "DENY", "forbid-borderline-to-vulnerable-shelter"),
        (2.75, "ELDER_HOME", "donate", "DENY", "forbid-borderline-to-vulnerable-shelter"),
        (2.75, "COMMUNITY_KITCHEN", "donate", "ALLOW", "permit-safe-food-actions"),
        (1.0, "ELDER_HOME", "donate", "ALLOW", "permit-safe-food-actions"),
        (1.0, "ORPHANAGE", "claim", "ALLOW", "permit-safe-food-actions"),
    ],
)
def test_cedar_policy_3_forbid_borderline_to_vulnerable_shelter(
    hours: float, recipient_type: str, action: str, expected_decision: str, expected_policy: str
):
    # At 2.75h + 30m pickup = 195m -> 45m remaining (< 60m borderline margin!)
    # At 1.0h + 30m pickup = 90m -> 150m remaining (>= 60m, safe for vulnerable shelters)
    assessment = evaluate_food_safety(FoodClass.DAIRY_PANEER, ContainerDepth.SHALLOW, hours, 30, 12.0)
    decision = evaluate_bhojguard_policy(
        CedarRequest(
            principal_id="ngo-shelter-01",
            action=action,
            batch_id="BATCH-SHELTER-01",
            assessment=assessment,
            recipient_type=recipient_type,
            pickup_eta_minutes=20,
        )
    )
    assert decision.decision == expected_decision
    assert expected_policy in decision.determining_policies


# ---------------------------------------------------------------------------
# 9. Cedar Policy 4: forbid-claim-without-valid-eta (8 cases)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "claim_eta,expected_decision,expected_policy",
    [
        (0, "DENY", "forbid-claim-without-valid-eta"),
        (-10, "DENY", "forbid-claim-without-valid-eta"),
        (121, "DENY", "forbid-claim-without-valid-eta"),
        (180, "DENY", "forbid-claim-without-valid-eta"),
        (1, "ALLOW", "permit-safe-food-actions"),
        (30, "ALLOW", "permit-safe-food-actions"),
        (90, "ALLOW", "permit-safe-food-actions"),
        (120, "ALLOW", "permit-safe-food-actions"),
    ],
)
def test_cedar_policy_4_forbid_claim_without_valid_eta(
    claim_eta: int, expected_decision: str, expected_policy: str
):
    # Paneer 1.5h (90m) + 30m default transit = 120m used -> 120m remainingSafeMinutes
    assessment = evaluate_food_safety(FoodClass.DAIRY_PANEER, ContainerDepth.SHALLOW, 1.5, 30, 12.0)
    assert assessment.remaining_safe_minutes == 120
    decision = evaluate_bhojguard_policy(
        CedarRequest(
            principal_id="ngo-driver-01",
            action="claim",
            batch_id="BATCH-ETA-01",
            assessment=assessment,
            recipient_type="COMMUNITY_KITCHEN",
            pickup_eta_minutes=claim_eta,
        )
    )
    assert decision.decision == expected_decision
    assert expected_policy in decision.determining_policies


# ---------------------------------------------------------------------------
# 10. Cedar Policy File Integrity, Fact-Checker, Polly & Lambda Handlers (10 cases)
# ---------------------------------------------------------------------------
def test_cedar_policy_file_contains_all_four_policies():
    policy_path = Path(__file__).resolve().parents[2] / "policies" / "bhojguard.cedar"
    text = policy_path.read_text(encoding="utf-8")
    for policy_id in [
        "permit-safe-food-actions",
        "forbid-donate-expired-batch",
        "forbid-reheat-risky-rice",
        "forbid-borderline-to-vulnerable-shelter",
        "forbid-claim-without-valid-eta",
    ]:
        assert f'@id("{policy_id}")' in text


def test_cedar_unknown_action_denied():
    assessment = evaluate_food_safety(FoodClass.DAIRY_PANEER, ContainerDepth.SHALLOW, 1.0, 20, 12.0)
    decision = evaluate_bhojguard_policy(
        CedarRequest(principal_id="u1", action="delete_all", batch_id="B1", assessment=assessment)
    )
    assert decision.decision == "DENY"


def test_fact_checker_passes_grounded_numbers():
    assessment = evaluate_food_safety(FoodClass.DAIRY_PANEER, ContainerDepth.SHALLOW, 1.5, 30, 12.0)
    ok, bad = verify_numeric_fidelity(
        "Paneer at 12.0°C for 1.5 hours has 120 safe minutes after a 30-minute pickup.",
        assessment,
    )
    assert ok is True
    assert bad == []


def test_fact_checker_blocks_hallucinated_numbers_and_falls_back():
    assessment = evaluate_food_safety(FoodClass.DAIRY_PANEER, ContainerDepth.SHALLOW, 4.5, 30, 12.0)
    exp = explain_assessment(
        assessment,
        bedrock_override_text={
            "english": "This paneer still has 180 safe minutes left!",
            "hindi": "अभी 180 सुरक्षित मिनट बचे हैं!",
        },
    )
    assert exp.source == "TEMPLATE_FALLBACK"
    assert exp.fact_check_passed is False
    assert "0 safe minutes" in exp.english


def test_fact_checker_accepts_verified_bedrock_output():
    assessment = evaluate_food_safety(FoodClass.DAIRY_PANEER, ContainerDepth.SHALLOW, 1.5, 30, 12.0)
    exp = explain_assessment(
        assessment,
        bedrock_override_text={
            "english": "Paneer at 12°C for 1.5 hours still has 120 safe minutes after 30 minutes transit.",
            "hindi": "12°C पर 1.5 घंटे बाद भी 120 सुरक्षित मिनट बचे हैं।",
        },
    )
    assert exp.source == "LIVE_BEDROCK_VERIFIED"
    assert exp.fact_check_passed is True


def test_explainer_template_for_rice_toxin_in_en_and_hi():
    assessment = evaluate_food_safety(FoodClass.COOKED_RICE, ContainerDepth.MEDIUM, 2.5, 20, 12.0)
    exp = explain_assessment(assessment)
    assert "Do not donate or reheat" in exp.english
    assert "कम्पोस्ट" in exp.hindi


def test_polly_audio_offline_fallback():
    audio_hi = synthesize_polly_audio("नमस्ते", language="hi")
    assert audio_hi["voiceId"] == "Aditi"
    assert audio_hi["languageCode"] == "hi-IN"
    audio_en = synthesize_polly_audio("Hello", language="en")
    assert audio_en["voiceId"] == "Kajal"


def test_lambda_evaluate_handler_returns_200():
    resp = evaluate_handler(
        {
            "body": json.dumps(
                {
                    "foodClass": "DAIRY_PANEER",
                    "containerDepth": "SHALLOW",
                    "hoursUnrefrigerated": 1.5,
                    "pickupEtaMinutes": 30,
                    "ambientTempC": 12.0,
                }
            )
        }
    )
    assert resp["statusCode"] == 200
    data = json.loads(resp["body"])
    assert data["assessment"]["verdict"] == "DONATE_TIER_A"
    assert data["assessment"]["remaining_safe_minutes"] == 120


def test_lambda_claim_handler_enforces_cedar_403_on_expired_batch():
    resp = claim_handler(
        {
            "body": json.dumps(
                {
                    "batchId": "BATCH-EXPIRED",
                    "orgId": "NGO-1",
                    "action": "donate",
                    "foodClass": "DAIRY_PANEER",
                    "containerDepth": "SHALLOW",
                    "hoursUnrefrigerated": 4.5,
                    "pickupEtaMinutes": 30,
                    "ambientTempC": 12.0,
                }
            )
        }
    )
    assert resp["statusCode"] == 403
    data = json.loads(resp["body"])
    assert data["cedar"]["decision"] == "DENY"
    assert "forbid-donate-expired-batch" in data["cedar"]["determining_policies"]


def test_lambda_timeout_handler_routes_to_compost_biogas():
    out = timeout_handler({"batchId": "BATCH-TIMEOUT-1"})
    assert out["status"] == "COMPOST_BIOGAS"
    assert out["verdict"] == "COMPOST_ONLY"
    assert out["remainingSafeMinutes"] == 0
