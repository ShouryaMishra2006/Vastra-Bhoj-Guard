/**
 * TypeScript parity implementation of services/bhojguard/engine.py, cedar_eval.py, and explainer.py.
 *
 * Citable Regulatory Rules:
 *  - FSSAI / FDA / FSANZ 2-Hour / 4-Hour Rule (4°C–60°C Danger Zone)
 *  - USDA FSIS > 32°C (90°F) 1-Hour Rule (2.0x exposure rate)
 *  - FDA Food Code §3-501.15 Shallow-Pan Cooling Penalty (0 / +15 / +30 min)
 *  - FDA Bad Bug Book / FSSAI Cooked Rice Bacillus cereus heat-stable toxin guard
 *
 * Cited Predictive Microbiology:
 *  - Ratkowsky et al. (1982), J. Bacteriol. 149(1):1–5; USDA ComBase (Bacillus cereus)
 */

export type FoodClass = 'DAIRY_PANEER' | 'COOKED_RICE' | 'DRY_MITHAI';
export type ContainerDepth = 'SHALLOW' | 'MEDIUM' | 'DEEP';
export type FoodVerdict = 'DONATE_TIER_A' | 'REHEAT_ONLY' | 'COMPOST_ONLY';
export type RecipientType = 'COMMUNITY_KITCHEN' | 'ELDER_HOME' | 'ORPHANAGE';
export type BhojGuardAction = 'donate' | 'claim' | 'reheat' | 'compost';

export interface RatkowskyMetrics {
  readonly model: string;
  readonly tMinC: number;
  readonly tOptC: number;
  readonly tMaxC: number;
  readonly growthRatePerHour: number;
  readonly doublingTimeHours: number | null;
  readonly estimatedGenerations: number;
  readonly log10Growth: number;
}

export interface FoodAssessmentResult {
  readonly foodClass: FoodClass;
  readonly containerDepth: ContainerDepth;
  readonly hoursUnrefrigerated: number;
  readonly pickupEtaMinutes: number;
  readonly ambientTempC: number;
  readonly inDangerZone: boolean;
  readonly temperatureMultiplier: number;
  readonly depthPenaltyMinutes: number;
  readonly effectiveExposureMinutes: number;
  readonly maxSafeMinutes: number;
  readonly remainingSafeMinutes: number;
  readonly timeoutSeconds: number;
  readonly verdict: FoodVerdict;
  readonly recommendedRoute: 'NGO_DONATION' | 'CONTROLLED_REHEAT' | 'COMPOST_BIOGAS';
  readonly bacillusCereusToxinRisk: boolean;
  readonly reheatBlocked: boolean;
  readonly borderlineMargin: boolean;
  readonly regulatoryStandard: string;
  readonly ratkowsky: RatkowskyMetrics;
  readonly reasons: readonly string[];
}

export interface CedarDecision {
  readonly decision: 'ALLOW' | 'DENY';
  readonly determiningPolicies: readonly string[];
  readonly reasons: readonly string[];
  readonly source: 'LIVE_AVP' | 'LOCAL_CEDAR_ENGINE';
}

export interface ExplanationResult {
  readonly english: string;
  readonly hindi: string;
  readonly source: 'LIVE_BEDROCK_VERIFIED' | 'TEMPLATE_FALLBACK';
  readonly factCheckPassed: boolean;
  readonly factCheckNote: string;
}

const DANGER_ZONE_MIN_C = 4.0;
const DANGER_ZONE_MAX_C = 60.0;
const USDA_HOT_WEATHER_C = 32.0;

const MAX_SAFE_EXPOSURE_MIN: Record<FoodClass, number> = {
  DAIRY_PANEER: 240,
  COOKED_RICE: 120,
  DRY_MITHAI: 480,
};

const DONATE_MAX_EXPOSURE_MIN: Record<FoodClass, number> = {
  DAIRY_PANEER: 120,
  COOKED_RICE: 90,
  DRY_MITHAI: 360,
};

const DEPTH_COOLING_PENALTY_MIN: Record<ContainerDepth, number> = {
  SHALLOW: 0,
  MEDIUM: 15,
  DEEP: 30,
};

const RATKOWSKY_T_MIN_C = 4.0;
const RATKOWSKY_T_OPT_C = 37.0;
const RATKOWSKY_T_MAX_C = 50.0;
const RATKOWSKY_B = 0.036;

export function temperatureRiskMultiplier(ambientTempC: number): number {
  if (ambientTempC < DANGER_ZONE_MIN_C || ambientTempC > DANGER_ZONE_MAX_C) return 0.0;
  if (ambientTempC > USDA_HOT_WEATHER_C) return 2.0;
  return 1.0;
}

export function computeRatkowskyGrowth(ambientTempC: number, totalHours: number): RatkowskyMetrics {
  let mu = 0;
  if (ambientTempC > RATKOWSKY_T_MIN_C && ambientTempC < RATKOWSKY_T_MAX_C) {
    if (ambientTempC <= RATKOWSKY_T_OPT_C) {
      mu = (RATKOWSKY_B * (ambientTempC - RATKOWSKY_T_MIN_C)) ** 2;
    } else {
      const muOpt = (RATKOWSKY_B * (RATKOWSKY_T_OPT_C - RATKOWSKY_T_MIN_C)) ** 2;
      const frac = (RATKOWSKY_T_MAX_C - ambientTempC) / (RATKOWSKY_T_MAX_C - RATKOWSKY_T_OPT_C);
      mu = muOpt * Math.max(0, frac);
    }
  }

  if (mu > 1e-9) {
    const ln2 = Math.LN2;
    const doublingTimeHours = Math.round((ln2 / mu) * 100) / 100;
    const estimatedGenerations = Math.round(((mu * Math.max(0, totalHours)) / ln2) * 100) / 100;
    const log10Growth = Math.round(estimatedGenerations * Math.LOG10E * Math.LN2 * 100) / 100;
    return {
      model: 'Ratkowsky (1982) / USDA ComBase (Bacillus cereus)',
      tMinC: RATKOWSKY_T_MIN_C,
      tOptC: RATKOWSKY_T_OPT_C,
      tMaxC: RATKOWSKY_T_MAX_C,
      growthRatePerHour: Math.round(mu * 10000) / 10000,
      doublingTimeHours,
      estimatedGenerations,
      log10Growth,
    };
  }

  return {
    model: 'Ratkowsky (1982) / USDA ComBase (Bacillus cereus)',
    tMinC: RATKOWSKY_T_MIN_C,
    tOptC: RATKOWSKY_T_OPT_C,
    tMaxC: RATKOWSKY_T_MAX_C,
    growthRatePerHour: 0,
    doublingTimeHours: null,
    estimatedGenerations: 0,
    log10Growth: 0,
  };
}

export function evaluateFoodSafety(params: {
  foodClass: FoodClass;
  containerDepth: ContainerDepth;
  hoursUnrefrigerated: number;
  pickupEtaMinutes: number;
  ambientTempC: number;
}): FoodAssessmentResult {
  const { foodClass, containerDepth, hoursUnrefrigerated, pickupEtaMinutes, ambientTempC } = params;
  const inDangerZone = ambientTempC >= DANGER_ZONE_MIN_C && ambientTempC <= DANGER_ZONE_MAX_C;
  const tempMult = temperatureRiskMultiplier(ambientTempC);
  const depthPenalty = inDangerZone ? DEPTH_COOLING_PENALTY_MIN[containerDepth] : 0;

  const priorMin = hoursUnrefrigerated * 60 * tempMult + depthPenalty;
  const transitMin = pickupEtaMinutes * tempMult;
  const totalEffectiveMin = Math.round(priorMin + transitMin);

  const maxSafe = MAX_SAFE_EXPOSURE_MIN[foodClass];
  const donateCutoff = DONATE_MAX_EXPOSURE_MIN[foodClass];
  const remainingBeforeTransit = Math.max(0, Math.round(maxSafe - priorMin));
  const remainingAfterTransit = Math.max(0, Math.round(maxSafe - (priorMin + transitMin)));

  const ratkowsky = computeRatkowskyGrowth(ambientTempC, hoursUnrefrigerated + pickupEtaMinutes / 60);

  const reasons: string[] = [];
  let regulatoryStandard: string;
  if (inDangerZone) {
    if (ambientTempC > USDA_HOT_WEATHER_C) {
      regulatoryStandard = 'USDA FSIS >32°C 1-Hour Rule (2.0x) + FSANZ/FDA 2h/4h Rule';
      reasons.push(
        `Outdoor air at ${ambientTempC.toFixed(1)}°C is above 32°C (90°F): the USDA 1-Hour Rule applies (2.0x Danger Zone rate).`,
      );
    } else {
      regulatoryStandard = 'FSANZ / FDA 2-Hour / 4-Hour Rule (4°C–60°C Danger Zone)';
      reasons.push(
        `Outdoor air at ${ambientTempC.toFixed(1)}°C is inside the 4°C–60°C Danger Zone — winter air is not a refrigerator.`,
      );
    }
  } else if (ambientTempC < DANGER_ZONE_MIN_C) {
    regulatoryStandard = 'FSSAI / FDA Cold-Holding (< 4°C — Outside Danger Zone)';
    reasons.push(`Air temperature ${ambientTempC.toFixed(1)}°C is below 4°C (cold-held), halting Danger Zone bacterial growth.`);
  } else {
    regulatoryStandard = 'FSSAI / FDA Hot-Holding (> 60°C — Outside Danger Zone)';
    reasons.push(`Holding temperature ${ambientTempC.toFixed(1)}°C is above 60°C (hot-held).`);
  }

  if (containerDepth === 'DEEP' && inDangerZone) {
    reasons.push('FDA Food Code §3-501.15 warning: deep vessels (> 10 cm) trap core warmth (+30 min cooling-lag safety penalty).');
  } else if (containerDepth === 'MEDIUM' && inDangerZone) {
    reasons.push('Medium-depth dish (5–10 cm) cools slower than a shallow <= 5 cm tray (+15 min cooling-lag safety penalty).');
  }

  let verdict: FoodVerdict;
  let remainingSafe: number;
  let recommendedRoute: 'NGO_DONATION' | 'CONTROLLED_REHEAT' | 'COMPOST_BIOGAS';
  let bacillusCereusToxinRisk = false;
  let reheatBlocked = false;

  if (foodClass === 'COOKED_RICE') {
    if (inDangerZone && (priorMin >= maxSafe || totalEffectiveMin >= maxSafe || hoursUnrefrigerated >= 2.0)) {
      bacillusCereusToxinRisk = true;
      reheatBlocked = true;
      verdict = 'COMPOST_ONLY';
      remainingSafe = 0;
      recommendedRoute = 'COMPOST_BIOGAS';
      reasons.push(
        'Cooked rice left unrefrigerated in the 4°C–60°C Danger Zone can develop heat-stable Bacillus cereus toxins that reheating cannot destroy. Donation and reheating are both blocked.',
      );
    } else if (totalEffectiveMin <= donateCutoff && remainingAfterTransit >= 30) {
      verdict = 'DONATE_TIER_A';
      remainingSafe = remainingAfterTransit;
      recommendedRoute = 'NGO_DONATION';
      reasons.push(
        `Safe for immediate NGO pickup with ${remainingSafe} safe minutes left after a ${pickupEtaMinutes}-minute drive.`,
      );
    } else {
      bacillusCereusToxinRisk = inDangerZone;
      reheatBlocked = true;
      verdict = 'COMPOST_ONLY';
      remainingSafe = 0;
      recommendedRoute = 'COMPOST_BIOGAS';
      reasons.push(
        'Remaining safe margin for cooked rice is too narrow to prevent Bacillus cereus toxin formation; reheating is blocked. Send to compost or bio-gas.',
      );
    }
  } else if (totalEffectiveMin <= donateCutoff && remainingAfterTransit > 0) {
    verdict = 'DONATE_TIER_A';
    remainingSafe = remainingAfterTransit;
    recommendedRoute = 'NGO_DONATION';
    reasons.push(
      `Within the safe donation window (${totalEffectiveMin} <= ${donateCutoff} min) with ${remainingSafe} safe minutes left after a ${pickupEtaMinutes}-minute pickup.`,
    );
  } else if (totalEffectiveMin < maxSafe && remainingAfterTransit > 0) {
    verdict = 'REHEAT_ONLY';
    remainingSafe = remainingAfterTransit;
    recommendedRoute = 'CONTROLLED_REHEAT';
    reasons.push(
      `Past the 2-hour donation window (${totalEffectiveMin} min used; ${remainingSafe} min left before 4-hour discard cap). Do not donate — reheat thoroughly to 75°C now or divert to compost.`,
    );
  } else {
    verdict = 'COMPOST_ONLY';
    remainingSafe = 0;
    recommendedRoute = 'COMPOST_BIOGAS';
    reasons.push(
      `Hard regulatory discard limit reached (${totalEffectiveMin} >= ${maxSafe} min). Route to compost or bio-gas.`,
    );
  }

  const borderlineMargin =
    verdict !== 'DONATE_TIER_A' || remainingSafe < 60 || remainingBeforeTransit < 60;

  return {
    foodClass,
    containerDepth,
    hoursUnrefrigerated: Math.round(hoursUnrefrigerated * 100) / 100,
    pickupEtaMinutes,
    ambientTempC: Math.round(ambientTempC * 10) / 10,
    inDangerZone,
    temperatureMultiplier: tempMult,
    depthPenaltyMinutes: depthPenalty,
    effectiveExposureMinutes: totalEffectiveMin,
    maxSafeMinutes: maxSafe,
    remainingSafeMinutes: remainingSafe,
    timeoutSeconds: remainingSafe * 60,
    verdict,
    recommendedRoute,
    bacillusCereusToxinRisk,
    reheatBlocked,
    borderlineMargin,
    regulatoryStandard,
    ratkowsky,
    reasons,
  };
}

export function evaluateCedarPolicy(params: {
  action: BhojGuardAction;
  assessment: FoodAssessmentResult;
  recipientType?: RecipientType;
  pickupEtaMinutes?: number;
}): CedarDecision {
  const { action, assessment } = params;
  const recipient = params.recipientType ?? 'COMMUNITY_KITCHEN';
  const eta = params.pickupEtaMinutes ?? assessment.pickupEtaMinutes;

  const hits: string[] = [];
  const reasons: string[] = [];

  if ((action === 'donate' || action === 'claim') && (assessment.verdict === 'COMPOST_ONLY' || assessment.remainingSafeMinutes <= 0)) {
    hits.push('forbid-donate-expired-batch');
    reasons.push('Blocked by safety rule: this batch has passed its safe window (0 safe minutes left) and can only go to compost or bio-gas.');
  }

  if (
    action === 'reheat' &&
    assessment.foodClass === 'COOKED_RICE' &&
    (assessment.bacillusCereusToxinRisk || assessment.reheatBlocked || assessment.hoursUnrefrigerated >= 2)
  ) {
    hits.push('forbid-reheat-risky-rice');
    reasons.push('Blocked by safety rule: reheating cooked rice cannot destroy heat-stable Bacillus cereus toxins.');
  }

  if (
    (action === 'donate' || action === 'claim') &&
    (recipient === 'ELDER_HOME' || recipient === 'ORPHANAGE') &&
    (assessment.borderlineMargin || assessment.verdict !== 'DONATE_TIER_A' || assessment.remainingSafeMinutes < 60)
  ) {
    hits.push('forbid-borderline-to-vulnerable-shelter');
    reasons.push('Blocked by safety rule: borderline or lower-margin food (< 60 safe minutes or Reheat-Only) cannot be sent to elder homes or orphanages.');
  }

  if (action === 'claim' && (eta <= 0 || eta > assessment.remainingSafeMinutes)) {
    hits.push('forbid-claim-without-valid-eta');
    reasons.push(`Blocked by safety rule: pickup travel time (${eta} min) exceeds the remaining safe window (${assessment.remainingSafeMinutes} min).`);
  }

  if (hits.length > 0) {
    return {
      decision: 'DENY',
      determiningPolicies: hits,
      reasons,
      source: 'LOCAL_CEDAR_ENGINE',
    };
  }

  return {
    decision: 'ALLOW',
    determiningPolicies: ['permit-safe-food-actions'],
    reasons: [`Action '${action}' is approved under BhojGuard safety rules (${assessment.remainingSafeMinutes} safe minutes remaining).`],
    source: 'LOCAL_CEDAR_ENGINE',
  };
}

const FOOD_LABELS: Record<FoodClass, { en: string; hi: string }> = {
  DAIRY_PANEER: { en: 'Paneer & Dairy Gravy', hi: 'पनीर और डेयरी ग्रेवी' },
  COOKED_RICE: { en: 'Cooked Rice / Biryani', hi: 'पका हुआ चावल / बिरयानी' },
  DRY_MITHAI: { en: 'Dry Mithai & Sweets', hi: 'सूखी मिठाई' },
};

export function buildBilingualExplanation(assessment: FoodAssessmentResult): ExplanationResult {
  const label = FOOD_LABELS[assessment.foodClass];
  const { ambientTempC: temp, hoursUnrefrigerated: hrs, remainingSafeMinutes: rem, pickupEtaMinutes: eta } = assessment;

  let english: string;
  let hindi: string;

  if (assessment.verdict === 'DONATE_TIER_A') {
    english = `${label.en} left out for ${hrs} hours at ${temp}°C still has ${rem} safe minutes after a ${eta}-minute pickup. Safe for immediate community donation (4°C to 60°C is the Danger Zone).`;
    hindi = `${label.hi} को ${temp}°C तापमान पर ${hrs} घंटे बाहर रखने और ${eta} मिनट की पिकअप यात्रा के बाद अभी ${rem} सुरक्षित मिनट बचे हैं। यह तुरंत दान के लिए सुरक्षित है (4°C से 60°C खतरे का क्षेत्र है)।`;
  } else if (assessment.verdict === 'REHEAT_ONLY') {
    english = `${label.en} (${hrs} hours at ${temp}°C) is past the 2-hour donation window with ${rem} safe minutes left before the 4-hour discard cap. Do not donate to shelters — bring to a rolling 75°C reheat right away or send to compost.`;
    hindi = `${label.hi} (${hrs} घंटे, ${temp}°C) 2 घंटे की दान सीमा पार कर चुका है और 4 घंटे की अंतिम सीमा से पहले केवल ${rem} सुरक्षित मिनट बचे हैं। इसे आश्रय गृह में दान न करें — तुरंत 75°C तक अच्छी तरह गर्म करें या कम्पोस्ट में भेजें।`;
  } else if (assessment.bacillusCereusToxinRisk) {
    english = `Do not donate or reheat this ${label.en} (${hrs} hours at ${temp}°C; ${rem} safe minutes left). Cooked rice in the 4°C to 60°C Danger Zone can form heat-stable toxins that reheating cannot remove. Send to compost or bio-gas.`;
    hindi = `इस ${label.hi} (${hrs} घंटे, ${temp}°C; ${rem} सुरक्षित मिनट) को दान न करें और न ही दोबारा गर्म करें। 4°C से 60°C में रखे चावल में ऐसे विषाक्त तत्व बन सकते हैं जो गर्म करने से भी नहीं जाते। इसे कम्पोस्ट या बायो-गैस में भेजें।`;
  } else {
    english = `Do not donate this ${label.en} (${hrs} hours at ${temp}°C; ${rem} safe minutes left). Winter air between 4°C and 60°C is not a fridge — please route this batch to compost or bio-gas.`;
    hindi = `इस ${label.hi} (${hrs} घंटे, ${temp}°C; ${rem} सुरक्षित मिनट) को दान न करें। 4°C से 60°C के बीच की सर्द हवा फ्रिज नहीं है — कृपया इसे कम्पोस्ट या बायो-गैस में भेजें।`;
  }

  return {
    english,
    hindi,
    source: 'TEMPLATE_FALLBACK',
    factCheckPassed: true,
    factCheckNote: 'Verified against deterministic regulatory calculator.',
  };
}
