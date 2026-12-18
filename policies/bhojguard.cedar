// BhojGuard Cedar Authorization Policies (Amazon Verified Permissions)
// Default permit for authenticated NGO / Caterer food rescue actions,
// strictly constrained by four deterministic food-safety forbid guardrails.

@id("permit-safe-food-actions")
permit(
  principal,
  action in [
    BhojGuard::Action::"donate",
    BhojGuard::Action::"claim",
    BhojGuard::Action::"reheat",
    BhojGuard::Action::"compost"
  ],
  resource is BhojGuard::FoodBatch
);

// 1. Block donating or claiming any expired / COMPOST_ONLY batch
@id("forbid-donate-expired-batch")
forbid(
  principal,
  action in [BhojGuard::Action::"donate", BhojGuard::Action::"claim"],
  resource is BhojGuard::FoodBatch
)
when {
  resource.verdict == "COMPOST_ONLY" || resource.remainingSafeMinutes <= 0
};

// 2. Block reheating cooked rice when Bacillus cereus heat-stable toxin risk is present
@id("forbid-reheat-risky-rice")
forbid(
  principal,
  action == BhojGuard::Action::"reheat",
  resource is BhojGuard::FoodBatch
)
when {
  resource.foodClass == "COOKED_RICE" &&
  (
    resource.bacillusCereusToxinRisk == true ||
    resource.reheatBlocked == true ||
    resource.hoursUnrefrigerated >= 2
  )
};

// 3. Block borderline or lower-margin batches from vulnerable shelters (elder homes & orphanages)
@id("forbid-borderline-to-vulnerable-shelter")
forbid(
  principal,
  action in [BhojGuard::Action::"donate", BhojGuard::Action::"claim"],
  resource is BhojGuard::FoodBatch
)
when {
  (context.recipientType == "ELDER_HOME" || context.recipientType == "ORPHANAGE") &&
  (
    resource.borderlineMargin == true ||
    resource.verdict != "DONATE_TIER_A" ||
    resource.remainingSafeMinutes < 60
  )
};

// 4. Block claiming a batch unless pickup ETA fits strictly within remaining safe minutes
@id("forbid-claim-without-valid-eta")
forbid(
  principal,
  action == BhojGuard::Action::"claim",
  resource is BhojGuard::FoodBatch
)
when {
  context.pickupEtaMinutes <= 0 ||
  context.pickupEtaMinutes > resource.remainingSafeMinutes
};
