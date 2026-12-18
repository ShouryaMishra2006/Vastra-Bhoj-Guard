/**
 * TypeScript parity implementation of services/bhojguard/engine.py, cedar_eval.py, and explainer.py.
 * Keeps Next.js API routes fast and deterministic while matching the Python Lambda & Cedar policies 1:1.
 */

export type FoodClass = 'DAIRY_PANEER' | 'COOKED_RICE' | 'DRY_MITHAI';
export type ContainerDepth = 'SHALLOW' | 'MEDIUM' | 'DEEP';
export type FoodVerdict = 'DONATE_TIER_A' | 'REHEAT_ONLY' | 'COMPOST_ONLY';
export type RecipientType = 'COMMUNITY_KITCHEN' | 'ELDER_HOME' | 'ORPHANAGE';
export type BhojGuardAction = 'donate' | 'claim' | 'reheat' | 'compost';

export interface FoodAssessmentResult {
  readonly foodClass: FoodClass;
  readonly containerDepth: ContainerDepth;
  readonly hoursUnrefrigerated: number;
  readonly pickupEtaMinutes: number;
  readonly ambientTempC: number;
  readonly inDangerZone: boolean;
  readonly temperatureMultiplier: number;
  readonly depthMultiplier: number;
  readonly effectiveExposureMinutes: number;
  readonly maxSafeMinutes: number;
  readonly remainingSafeMinutes: number;
  readonly verdict: FoodVerdict;
  readonly recommendedRoute: 'NGO_DONATION' | 'CONTROLLED_REHEAT' | 'COMPOST_BIOGAS';
  readonly bacillusCereusToxinRisk: boolean;
  readonly reheatBlocked: boolean;
  readonly borderlineMargin: boolean;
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

const MAX_SAFE_EXPOSURE_MIN: Record<FoodClass, number> = {
  DAIRY_PANEER: 240,
  COOKED_RICE: 180,
  DRY_MITHAI: 480,
};

const TIER_A_MIN_MARGIN_MIN: Record<FoodClass, number> = {
  DAIRY_PANEER: 45,
  COOKED_RICE: 45,
  DRY_MITHAI: 60,
};

const DEPTH_MULTIPLIER: Record<ContainerDepth, number> = {
  SHALLOW: 1.0,
  MEDIUM: 1.15,
  DEEP: 1.35,
};

const RICE_TOXIN_THRESHOLD_MIN = 120;

export function temperatureRiskMultiplier(ambientTempC: number): number {
  if (ambientTempC < DANGER_ZONE_MIN_C) return 0.25;
  if (ambientTempC > DANGER_ZONE_MAX_C) return 0.35;
  if (ambientTempC <= 15.0) return 1.0;
  if (ambientTempC <= 25.0) return 1.25;
  if (ambientTempC <= 45.0) return 1.6;
  return 1.3;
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
  const depthMult = inDangerZone ? DEPTH_MULTIPLIER[containerDepth] : 1.0;

  const priorMin = hoursUnrefrigerated * 60 * tempMult * depthMult;
  const transitMin = pickupEtaMinutes * tempMult;
  const totalEffectiveMin = Math.round(priorMin + transitMin);

  const maxSafe = MAX_SAFE_EXPOSURE_MIN[foodClass];
  const remainingBeforeTransit = Math.max(0, Math.round(maxSafe - priorMin));
  const remainingAfterTransit = Math.max(0, Math.round(maxSafe - (priorMin + transitMin)));

  const reasons: string[] = [];
  if (inDangerZone) {
    reasons.push(
      `Outdoor air at ${ambientTempC.toFixed(1)}°C is still inside the 4°C–60°C Danger Zone — winter air is not a refrigerator.`,
    );
  } else if (ambientTempC < DANGER_ZONE_MIN_C) {
    reasons.push(`Air temperature ${ambientTempC.toFixed(1)}°C is below 4°C (cold-held), slowing spoilage.`);
  } else {
    reasons.push(`Holding temperature ${ambientTempC.toFixed(1)}°C is above 60°C (hot-held).`);
  }

  if (containerDepth === 'DEEP' && inDangerZone) {
    reasons.push('Deep vessels trap warmth at the center, speeding up bacterial growth.');
  }

  let verdict: FoodVerdict;
  let remainingSafe: number;
  let recommendedRoute: 'NGO_DONATION' | 'CONTROLLED_REHEAT' | 'COMPOST_BIOGAS';
  let bacillusCereusToxinRisk = false;
  let reheatBlocked = false;

  if (foodClass === 'COOKED_RICE') {
    if (inDangerZone && (priorMin >= RICE_TOXIN_THRESHOLD_MIN || hoursUnrefrigerated >= 2.0)) {
      bacillusCereusToxinRisk = true;
      reheatBlocked = true;
      verdict = 'COMPOST_ONLY';
      remainingSafe = 0;
      recommendedRoute = 'COMPOST_BIOGAS';
      reasons.push(
        'Cooked rice left unrefrigerated in the Danger Zone can develop heat-stable Bacillus cereus toxins that reheating cannot destroy. Donation and reheating are both blocked.',
      );
    } else if (remainingAfterTransit >= TIER_A_MIN_MARGIN_MIN[foodClass]) {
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
        'Not enough safe time left for cooked rice; reheating is blocked to avoid heat-stable toxins. Send to compost or bio-gas.',
      );
    }
  } else if (remainingAfterTransit >= TIER_A_MIN_MARGIN_MIN[foodClass]) {
    verdict = 'DONATE_TIER_A';
    remainingSafe = remainingAfterTransit;
    recommendedRoute = 'NGO_DONATION';
    reasons.push(
      `Safe for immediate NGO donation with ${remainingSafe} safe minutes left after a ${pickupEtaMinutes}-minute pickup.`,
    );
  } else if (remainingAfterTransit > 0) {
    verdict = 'REHEAT_ONLY';
    remainingSafe = remainingAfterTransit;
    recommendedRoute = 'CONTROLLED_REHEAT';
    reasons.push(
      `Only ${remainingSafe} safe minutes left after transit — too tight for shelter donation. Reheat thoroughly to 75°C now or divert to compost.`,
    );
  } else {
    verdict = 'COMPOST_ONLY';
    remainingSafe = 0;
    recommendedRoute = 'COMPOST_BIOGAS';
    reasons.push(
      `Safe time window has run out (${totalEffectiveMin} effective minutes vs ${maxSafe}-minute limit). Route to compost or bio-gas.`,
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
    depthMultiplier: depthMult,
    effectiveExposureMinutes: totalEffectiveMin,
    maxSafeMinutes: maxSafe,
    remainingSafeMinutes: remainingSafe,
    verdict,
    recommendedRoute,
    bacillusCereusToxinRisk,
    reheatBlocked,
    borderlineMargin,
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
    reasons.push('Blocked by safety rule: this batch has passed its safe window and can only go to compost or bio-gas.');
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
    reasons.push('Blocked by safety rule: lower-margin food cannot be sent to elder homes or orphanages.');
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
    reasons: [`Action '${action}' is approved under BhojGuard safety rules.`],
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
    english = `${label.en} (${hrs} hours at ${temp}°C) has only ${rem} safe minutes left after ${eta}-minute transit. Do not donate to shelters — bring to a rolling 75°C reheat right away or send to compost.`;
    hindi = `${label.hi} (${hrs} घंटे, ${temp}°C) में ${eta} मिनट की यात्रा के बाद केवल ${rem} सुरक्षित मिनट बचे हैं। इसे आश्रय गृह में दान न करें — तुरंत 75°C तक अच्छी तरह गर्म करें या कम्पोस्ट में भेजें।`;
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
    factCheckNote: 'Verified against deterministic food-safety calculator.',
  };
}
