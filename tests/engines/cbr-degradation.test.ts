import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRetainedCase,
  evaluateCbrValuation,
  retrieveNearestCases,
  settleTripReturn,
  validateTradeInUpgrade,
} from '../../src/server/engines/cbr-degradation';
import { SEED_DEGRADATION_CASES } from '../../src/server/repositories/seed-data';

describe('CBR Degradation Engine (Retrieve -> Reuse -> Revise -> Retain)', () => {
  it('retrieves nearest cases within matching fabricType partition and computes cycle step-down + floor cap', () => {
    const query = {
      fabricType: 'DOWN_800' as const,
      monthsUsed: 16,
      tripCount: 8,
      climateProfile: 'SUBZERO_FOG_WINDY' as const,
      s3ProofInspectionScore: 0.75,
      originalPriceInr: 2500,
      rentalBasePriceInr: 800,
    };

    const matches = retrieveNearestCases(query, SEED_DEGRADATION_CASES);
    assert.equal(matches.length, 3);
    assert.ok(matches[0]?.caseId.startsWith('BENCH-DOWN-'));

    const valuation = evaluateCbrValuation(query, SEED_DEGRADATION_CASES);
    assert.equal(valuation.floorPriceCapInr, 500); // 20% of 2500
    assert.ok(valuation.degradedTradeInValueInr >= valuation.floorPriceCapInr);
    assert.equal(valuation.cycleRentalPricesInr.cycle0, 800);
    assert.equal(valuation.cycleRentalPricesInr.cycle1, 624); // 800 * 0.78
    assert.ok(valuation.cycleRentalPricesInr.cycle2 <= valuation.cycleRentalPricesInr.cycle1);
    assert.ok(valuation.cycleRentalPricesInr.cycle2 >= valuation.floorPriceCapInr);
  });

  it('enforces the Strict Upgrade Rule (upgradedItemPrice >= degradedTradeInValue)', () => {
    const blocked = validateTradeInUpgrade(1400, 1650);
    assert.equal(blocked.allowed, false);

    const allowed = validateTradeInUpgrade(2350, 1650);
    assert.equal(allowed.allowed, true);
    assert.equal(allowed.netPayableInr, 700);
  });

  it('settles post-trip return with ₹30-₹40 sanitization fee and retains new verified case', () => {
    const settlement = settleTripReturn({
      paidAmountInr: 680,
      category: 'OUTERWEAR',
      currentCycleCount: 0,
      currentRentalPriceInr: 680,
      floorPriceCapInr: 470,
    });
    assert.equal(settlement.sanitizationFeeInr, 40);
    assert.equal(settlement.refundAmountInr, 640);
    assert.equal(settlement.nextCycleCount, 1);
    assert.equal(settlement.nextCycleRentalPriceInr, 530);

    const retained = buildRetainedCase({
      inspectionId: 'ORD-99',
      fabricType: 'DOWN_800',
      monthsUsed: 6,
      tripCount: 2,
      climateProfile: 'SUBZERO_FOG_WINDY',
      s3ProofInspectionScore: 0.85,
      observedDegradationRatio: 0.2,
      nowMs: 1765500000000,
    });
    assert.equal(retained.caseId, 'CASE-ORD-99');
    assert.equal(retained.climateSeverity, 1.0);
  });
});
