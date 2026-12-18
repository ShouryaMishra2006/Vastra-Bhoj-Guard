"""
Cedar Policy Evaluator for BhojGuard.

Evaluates the 4 forbid policies defined in policies/bhojguard.cedar locally
with exact Cedar semantics (forbid overrides permit), and supports live
Amazon Verified Permissions (AVP) when VERIFIED_PERMISSIONS_POLICY_STORE_ID
is configured in AWS.
"""

from __future__ import annotations

import os
from dataclasses import asdict, dataclass
from typing import Any

from .engine import FoodAssessmentResult

VALID_ACTIONS = frozenset({"donate", "claim", "reheat", "compost"})
VULNERABLE_RECIPIENT_TYPES = frozenset({"ELDER_HOME", "ORPHANAGE"})


@dataclass(frozen=True)
class CedarRequest:
    principal_id: str
    action: str  # "donate" | "claim" | "reheat" | "compost"
    batch_id: str
    assessment: FoodAssessmentResult
    recipient_type: str = "COMMUNITY_KITCHEN"  # "COMMUNITY_KITCHEN" | "ELDER_HOME" | "ORPHANAGE"
    pickup_eta_minutes: int | None = None


@dataclass(frozen=True)
class CedarDecision:
    decision: str  # "ALLOW" | "DENY"
    determining_policies: tuple[str, ...]
    reasons: tuple[str, ...]
    source: str  # "LIVE_AVP" | "LOCAL_CEDAR_ENGINE"

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["determining_policies"] = list(self.determining_policies)
        data["reasons"] = list(self.reasons)
        return data


def _evaluate_local_cedar(req: CedarRequest) -> CedarDecision:
    action = req.action.lower().strip()
    if action not in VALID_ACTIONS:
        return CedarDecision(
            decision="DENY",
            determining_policies=("default-deny-unknown-action",),
            reasons=(f"Action '{req.action}' is not permitted by BhojGuard policy.",),
            source="LOCAL_CEDAR_ENGINE",
        )

    a = req.assessment
    recipient = req.recipient_type.upper().strip()
    pickup_eta = req.pickup_eta_minutes if req.pickup_eta_minutes is not None else a.pickup_eta_minutes

    forbid_hits: list[str] = []
    reasons: list[str] = []

    # Policy 1: forbid-donate-expired-batch
    if action in ("donate", "claim") and (a.verdict == "COMPOST_ONLY" or a.remaining_safe_minutes <= 0):
        forbid_hits.append("forbid-donate-expired-batch")
        reasons.append(
            "Blocked by safety policy: this batch has passed its safe window and can only go to compost or bio-gas."
        )

    # Policy 2: forbid-reheat-risky-rice
    if action == "reheat" and a.food_class == "COOKED_RICE" and (
        a.bacillus_cereus_toxin_risk or a.reheat_blocked or a.hours_unrefrigerated >= 2.0
    ):
        forbid_hits.append("forbid-reheat-risky-rice")
        reasons.append(
            "Blocked by safety policy: reheating cooked rice cannot destroy heat-stable Bacillus cereus toxins."
        )

    # Policy 3: forbid-borderline-to-vulnerable-shelter
    if (
        action in ("donate", "claim")
        and recipient in VULNERABLE_RECIPIENT_TYPES
        and (a.borderline_margin or a.verdict != "DONATE_TIER_A" or a.remaining_safe_minutes < 60)
    ):
        forbid_hits.append("forbid-borderline-to-vulnerable-shelter")
        reasons.append(
            f"Blocked by safety policy: borderline or low-margin food cannot be sent to a vulnerable shelter ({recipient.replace('_', ' ').title()})."
        )

    # Policy 4: forbid-claim-without-valid-eta
    if action == "claim" and (pickup_eta <= 0 or pickup_eta > a.remaining_safe_minutes):
        forbid_hits.append("forbid-claim-without-valid-eta")
        reasons.append(
            f"Blocked by safety policy: pickup travel time ({pickup_eta} min) must be positive and within the remaining safe window ({a.remaining_safe_minutes} min)."
        )

    if forbid_hits:
        return CedarDecision(
            decision="DENY",
            determining_policies=tuple(forbid_hits),
            reasons=tuple(reasons),
            source="LOCAL_CEDAR_ENGINE",
        )

    return CedarDecision(
        decision="ALLOW",
        determining_policies=("permit-safe-food-actions",),
        reasons=(f"Action '{action}' is allowed under BhojGuard safety policies.",),
        source="LOCAL_CEDAR_ENGINE",
    )


def evaluate_bhojguard_policy(req: CedarRequest) -> CedarDecision:
    """
    Evaluate BhojGuard Cedar policies. Uses Amazon Verified Permissions when
    VERIFIED_PERMISSIONS_POLICY_STORE_ID is set and boto3 is available;
    otherwise runs the exact local Cedar evaluator.
    """
    policy_store_id = os.getenv("VERIFIED_PERMISSIONS_POLICY_STORE_ID")
    if policy_store_id:
        try:
            import boto3  # type: ignore

            client = boto3.client("verifiedpermissions", region_name=os.getenv("AWS_REGION", "ap-southeast-1"))
            a = req.assessment
            pickup_eta = req.pickup_eta_minutes if req.pickup_eta_minutes is not None else a.pickup_eta_minutes
            resp = client.is_authorized(
                policyStoreId=policy_store_id,
                principal={"entityType": "BhojGuard::User", "entityId": req.principal_id},
                action={"actionType": "BhojGuard::Action", "actionId": req.action.lower()},
                resource={"entityType": "BhojGuard::FoodBatch", "entityId": req.batch_id},
                context={
                    "contextMap": {
                        "recipientType": {"string": req.recipient_type.upper()},
                        "pickupEtaMinutes": {"long": int(pickup_eta)},
                    }
                },
                entities={
                    "entityList": [
                        {
                            "identifier": {"entityType": "BhojGuard::FoodBatch", "entityId": req.batch_id},
                            "attributes": {
                                "verdict": {"string": a.verdict},
                                "foodClass": {"string": a.food_class},
                                "remainingSafeMinutes": {"long": int(a.remaining_safe_minutes)},
                                "hoursUnrefrigerated": {"long": int(round(a.hours_unrefrigerated))},
                                "bacillusCereusToxinRisk": {"boolean": bool(a.bacillus_cereus_toxin_risk)},
                                "reheatBlocked": {"boolean": bool(a.reheat_blocked)},
                                "borderlineMargin": {"boolean": bool(a.borderline_margin)},
                            },
                        }
                    ]
                },
            )
            avp_decision = str(resp.get("decision", "DENY")).upper()
            determining = tuple(p.get("policyId", "avp-policy") for p in resp.get("determiningPolicies", []))
            local = _evaluate_local_cedar(req)
            return CedarDecision(
                decision=avp_decision,
                determining_policies=determining or local.determining_policies,
                reasons=local.reasons,
                source="LIVE_AVP",
            )
        except Exception:
            # Deterministic fail-safe fallback to local Cedar evaluator
            return _evaluate_local_cedar(req)

    return _evaluate_local_cedar(req)
