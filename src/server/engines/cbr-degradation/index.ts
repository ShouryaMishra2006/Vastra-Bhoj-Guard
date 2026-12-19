import cbrConfigJson from '../config/cbr-config.json';
import type { ClimateProfile, FabricType } from '../../domain/types';

export interface CbrConfig {
  readonly topK: number;
  readonly featureRanges: {
    readonly monthsUsedMax: number;
    readonly tripCountMax: number;
  };
  readonly featureWeights: {
    readonly s3ProofInspectionScore: number;
    readonly monthsUsed: number;
    readonly tripCount: number;
    readonly climateSeverity: number;
  };
  readonly climateSeverityMap: Record<ClimateProfile, number>;
  readonly floorPriceRatioByFabric: Record<FabricType, number>;
  readonly minAbsoluteFloorInr: number;
  readonly cycleStepDownRate: number;
  readonly maxDegradationRatio: number;
  readonly proofPenaltyThreshold: number;
  readonly proofPenaltySlope: number;
  readonly sanitizationFeeByCategory: Record<
    'OUTERWEAR' | 'MID_LAYER' | 'FOOTWEAR' | 'ACCESSORY' | 'NUTRITION',
    number
  >;
}

export const DEFAULT_CBR_CONFIG: CbrConfig = cbrConfigJson as CbrConfig;

export interface DegradationCaseRecord {
  readonly caseId: string;
  readonly fabricType: FabricType;
  readonly monthsUsed: number;
  readonly tripCount: number;
  readonly climateSeverity: number;
  readonly s3ProofInspectionScore: number;
  readonly observedDegradationRatio: number;
  readonly proofPhotoKey?: string;
  readonly createdAtMs: number;
}

export interface CbrQueryInput {
  readonly fabricType: FabricType;
  readonly monthsUsed: number;
  readonly tripCount: number;
  readonly climateProfile: ClimateProfile;
  readonly s3ProofInspectionScore: number;
  readonly originalPriceInr: number;
  readonly rentalBasePriceInr?: number;
  readonly currentCycleCount?: number;
}

export interface RetrievedCaseMatch {
  readonly caseId: string;
  readonly distance: number;
  readonly similarity: number;
  readonly observedDegradationRatio: number;
}

export interface CbrValuationResult {
  readonly predictedDegradationRatio: number;
  readonly degradedTradeInValueInr: number;
  readonly floorPriceCapInr: number;
  readonly cycleRentalPricesInr: {
    readonly cycle0: number;
    readonly cycle1: number;
    readonly cycle2: number;
    readonly activeCyclePriceInr: number;
  };
  readonly topMatches: readonly RetrievedCaseMatch[];
  readonly usedColdStartFallback: boolean;
}

export interface UpgradeCheckResult {
  readonly allowed: boolean;
  readonly upgradedItemPriceInr: number;
  readonly degradedTradeInValueInr: number;
  readonly netPayableInr: number;
  readonly reason?: string;
}

export interface ReturnSettlementResult {
  readonly paidAmountInr: number;
  readonly sanitizationFeeInr: number;
  readonly refundAmountInr: number;
  readonly previousCycleCount: number;
  readonly nextCycleCount: number;
  readonly nextCycleRentalPriceInr: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Step 1 (Retrieve): Computes weighted normalized Euclidean similarity between query gear
 * and historical cases in the same fabricType partition, returning top-K nearest neighbors.
 */
export function retrieveNearestCases(
  query: CbrQueryInput,
  cases: readonly DegradationCaseRecord[],
  config: CbrConfig = DEFAULT_CBR_CONFIG,
): RetrievedCaseMatch[] {
  const qClimate = config.climateSeverityMap[query.climateProfile];
  const w = config.featureWeights;
  const r = config.featureRanges;

  const matches: RetrievedCaseMatch[] = [];
  for (const c of cases) {
    if (c.fabricType !== query.fabricType) {
      continue;
    }
    const dProof = clamp(query.s3ProofInspectionScore - c.s3ProofInspectionScore, -1, 1);
    const dMonths = (query.monthsUsed - c.monthsUsed) / r.monthsUsedMax;
    const dTrips = (query.tripCount - c.tripCount) / r.tripCountMax;
    const dClimate = qClimate - c.climateSeverity;

    const distance = Math.sqrt(
      w.s3ProofInspectionScore * dProof * dProof +
        w.monthsUsed * dMonths * dMonths +
        w.tripCount * dTrips * dTrips +
        w.climateSeverity * dClimate * dClimate,
    );
    // Sharp inverse-distance-squared kernel weights genuinely close neighbors strongly
    const similarity = 1 / (1 + 8 * distance * distance);

    matches.push({
      caseId: c.caseId,
      distance,
      similarity,
      observedDegradationRatio: c.observedDegradationRatio,
    });
  }

  matches.sort((a, b) => b.similarity - a.similarity);
  return matches.slice(0, config.topK);
}

/**
 * Steps 2 & 3 (Reuse & Revise): Estimates degradation, sets trade-in credit,
 * computes hard floor-price cap, and derives Cycle 0 -> Cycle 1 -> Cycle 2+ rental prices.
 */
export function evaluateCbrValuation(
  query: CbrQueryInput,
  caseLibrary: readonly DegradationCaseRecord[],
  config: CbrConfig = DEFAULT_CBR_CONFIG,
): CbrValuationResult {
  const topMatches = retrieveNearestCases(query, caseLibrary, config);
  const usedColdStartFallback = topMatches.length < 3;

  let baseDegradation: number;
  if (topMatches.length === 0) {
    const climateSev = config.climateSeverityMap[query.climateProfile];
    baseDegradation = clamp(
      (1 - query.s3ProofInspectionScore) * 0.5 +
        (query.monthsUsed / config.featureRanges.monthsUsedMax) * 0.25 +
        (query.tripCount / config.featureRanges.tripCountMax) * 0.15 +
        climateSev * 0.1,
      0.05,
      config.maxDegradationRatio,
    );
  } else {
    let weightedSum = 0;
    let totalSim = 0;
    for (const m of topMatches) {
      weightedSum += m.similarity * m.observedDegradationRatio;
      totalSim += m.similarity;
    }
    const caseAvg = totalSim > 0 ? weightedSum / totalSim : 0.35;
    if (usedColdStartFallback) {
      const heuristicPrior = clamp(1 - query.s3ProofInspectionScore, 0.05, 0.75);
      baseDegradation = 0.65 * caseAvg + 0.35 * heuristicPrior;
    } else {
      baseDegradation = caseAvg;
    }
  }

  // Revise: extra penalty if proof inspection score falls below threshold
  const proofDeficit = Math.max(0, config.proofPenaltyThreshold - query.s3ProofInspectionScore);
  const revisedDegradation = clamp(
    baseDegradation + proofDeficit * config.proofPenaltySlope,
    0.05,
    config.maxDegradationRatio,
  );

  const floorRatio = config.floorPriceRatioByFabric[query.fabricType] ?? 0.15;
  const floorPriceCapInr = Math.max(
    config.minAbsoluteFloorInr,
    Math.round(query.originalPriceInr * floorRatio),
  );

  const rawTradeIn = Math.round(query.originalPriceInr * (1 - revisedDegradation));
  const degradedTradeInValueInr = Math.max(floorPriceCapInr, rawTradeIn);

  const baseRental = query.rentalBasePriceInr ?? Math.round(query.originalPriceInr * 0.32);
  const cyclePrice = (cycle: number): number =>
    Math.max(
      floorPriceCapInr,
      Math.round(baseRental * Math.pow(1 - config.cycleStepDownRate, Math.max(0, cycle))),
    );

  const cycle0 = cyclePrice(0);
  const cycle1 = cyclePrice(1);
  const cycle2 = cyclePrice(2);
  const activeCyclePriceInr = cyclePrice(query.currentCycleCount ?? 0);

  return {
    predictedDegradationRatio: revisedDegradation,
    degradedTradeInValueInr,
    floorPriceCapInr,
    cycleRentalPricesInr: {
      cycle0,
      cycle1,
      cycle2,
      activeCyclePriceInr,
    },
    topMatches,
    usedColdStartFallback,
  };
}

/**
 * Enforces the Strict Upgrade Rule:
 * User can only exchange toward an item where upgradedItemPrice >= degradedTradeInValue,
 * paying (upgradedItemPrice - degradedTradeInValue).
 */
export function validateTradeInUpgrade(
  upgradedItemPriceInr: number,
  degradedTradeInValueInr: number,
): UpgradeCheckResult {
  if (upgradedItemPriceInr < degradedTradeInValueInr) {
    return {
      allowed: false,
      upgradedItemPriceInr,
      degradedTradeInValueInr,
      netPayableInr: 0,
      reason: `Upgraded item price (₹${upgradedItemPriceInr}) must be >= degraded trade-in credit (₹${degradedTradeInValueInr}).`,
    };
  }
  return {
    allowed: true,
    upgradedItemPriceInr,
    degradedTradeInValueInr,
    netPayableInr: upgradedItemPriceInr - degradedTradeInValueInr,
  };
}

/**
 * Computes post-trip return refund (deducting flat ₹30-₹40 sanitization fee),
 * increments cycleCount, and steps down next-cycle rental price capped at floorPriceCapInr.
 */
export function settleTripReturn(params: {
  readonly paidAmountInr: number;
  readonly category: 'OUTERWEAR' | 'MID_LAYER' | 'FOOTWEAR' | 'ACCESSORY' | 'NUTRITION';
  readonly currentCycleCount: number;
  readonly currentRentalPriceInr: number;
  readonly floorPriceCapInr: number;
  readonly customSanitizationFeeInr?: number;
  readonly config?: CbrConfig;
}): ReturnSettlementResult {
  const cfg = params.config ?? DEFAULT_CBR_CONFIG;
  const rawFee = params.customSanitizationFeeInr ?? cfg.sanitizationFeeByCategory[params.category];
  const sanitizationFeeInr = clamp(rawFee, 30, 40);
  const refundAmountInr = Math.max(0, params.paidAmountInr - sanitizationFeeInr);
  const nextCycleCount = params.currentCycleCount + 1;
  const nextCycleRentalPriceInr = Math.max(
    params.floorPriceCapInr,
    Math.round(params.currentRentalPriceInr * (1 - cfg.cycleStepDownRate)),
  );

  return {
    paidAmountInr: params.paidAmountInr,
    sanitizationFeeInr,
    refundAmountInr,
    previousCycleCount: params.currentCycleCount,
    nextCycleCount,
    nextCycleRentalPriceInr,
  };
}

/**
 * Step 4 (Retain): Converts a post-trip store inspection outcome into a verified
 * historical case record for the DegradationCases library.
 */
export function buildRetainedCase(params: {
  readonly inspectionId: string;
  readonly fabricType: FabricType;
  readonly monthsUsed: number;
  readonly tripCount: number;
  readonly climateProfile: ClimateProfile;
  readonly s3ProofInspectionScore: number;
  readonly observedDegradationRatio: number;
  readonly proofPhotoKey?: string;
  readonly nowMs: number;
  readonly config?: CbrConfig;
}): DegradationCaseRecord {
  const cfg = params.config ?? DEFAULT_CBR_CONFIG;
  return {
    caseId: `CASE-${params.inspectionId}`,
    fabricType: params.fabricType,
    monthsUsed: Math.max(0, params.monthsUsed),
    tripCount: Math.max(0, params.tripCount),
    climateSeverity: cfg.climateSeverityMap[params.climateProfile],
    s3ProofInspectionScore: clamp(params.s3ProofInspectionScore, 0, 1),
    observedDegradationRatio: clamp(params.observedDegradationRatio, 0, cfg.maxDegradationRatio),
    proofPhotoKey: params.proofPhotoKey,
    createdAtMs: params.nowMs,
  };
}
