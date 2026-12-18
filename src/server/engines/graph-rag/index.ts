import type { AgeGroup, CatalogItem, ClimateProfile } from '../../domain/types';

export type GraphNodeType =
  | 'CITY'
  | 'CLIMATEPROFILE'
  | 'AGEGROUP'
  | 'GARMENTSKU'
  | 'FABRICTECH'
  | 'NUTRITIONKIT'
  | 'HEALTHCONSTRAINT';

export type GraphRelationType =
  | 'HAS_FORECAST_PROFILE'
  | 'POPULAR_IN'
  | 'REQUIRES_TECH'
  | 'SUITED_FOR'
  | 'BENEFITS_FROM'
  | 'MITIGATED_BY'
  | 'USES_TECH'
  | 'PAIRS_WITH';

export interface GraphNode {
  readonly nodeKey: string; // NODE#<type>#<id>
  readonly type: GraphNodeType;
  readonly id: string;
  readonly label: string;
  readonly attributes: Readonly<Record<string, string | number | boolean>>;
}

export interface GraphEdge {
  readonly sourceNodeKey: string;
  readonly edgeKey: string; // EDGE#<relation>#<targetType>#<targetId>
  readonly relation: GraphRelationType;
  readonly targetNodeKey: string;
  readonly targetType: GraphNodeType;
  readonly targetId: string;
  readonly weight: number; // [0, 1]
  readonly reason: string;
}

export interface ParsedConciergeIntent {
  readonly rawQuery: string;
  readonly cityId: string;
  readonly ageGroup: AgeGroup;
  readonly budgetInr: number;
  readonly healthConstraints: readonly string[];
  readonly preferLightweight: boolean;
  readonly requestedNutrition: boolean;
  readonly layoverHours?: number;
}

export interface DestinationWeatherContext {
  readonly cityId: string;
  readonly arrivalDateIso: string;
  readonly minTempC: number;
  readonly maxTempC: number;
  readonly visibilityMeters: number;
  readonly climateProfile: ClimateProfile;
}

export interface SubgraphRetrievalResult {
  readonly visitedNodes: readonly GraphNode[];
  readonly traversedEdges: readonly GraphEdge[];
  readonly candidateSkus: readonly string[];
  readonly candidateNutritionIds: readonly string[];
  readonly hopDepthReached: number;
}

export interface RankedBundleCandidate {
  readonly item: CatalogItem;
  readonly score: number;
  readonly breakdown: {
    readonly weatherMatch: number;
    readonly ageHealthFit: number;
    readonly cityPopularity: number;
    readonly ratingScore: number;
    readonly circularAvail: number;
  };
  readonly antiOverbuySuppressed: boolean;
  readonly suppressionReason?: string;
}

export interface ConciergeRecommendationPlan {
  readonly intent: ParsedConciergeIntent;
  readonly weather: DestinationWeatherContext;
  readonly subgraph: SubgraphRetrievalResult;
  readonly clothingBundle: readonly RankedBundleCandidate[];
  readonly nutritionBundle: readonly RankedBundleCandidate[];
  readonly suppressedItems: readonly RankedBundleCandidate[];
  readonly totalBundleCostInr: number;
  readonly antiOverbuyAdvice: string;
  readonly bedrockPrompt: string;
}

const KNOWN_CITIES = ['MANALI', 'NEW_DELHI', 'DELHI', 'SHIMLA', 'GORAKHPUR', 'AGRA', 'LEH', 'SRINAGAR', 'MUMBAI'];

/**
 * Extracts structured travel, age, budget, and health intent from natural-language or voice input.
 */
export function parseConciergeIntent(rawQuery: string): ParsedConciergeIntent {
  const lower = rawQuery.toLowerCase();

  let cityId = 'MANALI';
  for (const c of KNOWN_CITIES) {
    const token = c.toLowerCase().replace('_', ' ');
    if (lower.includes(token)) {
      cityId = c === 'DELHI' ? 'NEW_DELHI' : c;
      break;
    }
  }

  let ageGroup: AgeGroup = 'ALL_AGES';
  const ageMatch = lower.match(/(\d{2})\s*[- ]?(year|yr|yo)/);
  if (
    (ageMatch && Number(ageMatch[1]) >= 60) ||
    lower.includes('senior') ||
    lower.includes('elderly') ||
    lower.includes('grandparent')
  ) {
    ageGroup = 'SENIOR_60_PLUS';
  } else if (lower.includes('kid') || lower.includes('child') || lower.includes('family')) {
    ageGroup = 'FAMILY_KIDS';
  }

  let budgetInr = 2500;
  const budgetMatch = lower.match(/(?:under|below|budget|max|₹|rs\.?)\s*₹?\s*([0-9][0-9,]{2,5})/);
  if (budgetMatch && budgetMatch[1]) {
    const parsed = Number(budgetMatch[1].replace(/,/g, ''));
    if (Number.isFinite(parsed) && parsed >= 300) {
      budgetInr = parsed;
    }
  }

  const healthConstraints: string[] = [];
  if (lower.includes('joint') || lower.includes('arthritis') || lower.includes('knee')) {
    healthConstraints.push('JOINT_CARE');
  }
  if (lower.includes('fog') || lower.includes('smog') || lower.includes('asthma') || lower.includes('breath') || lower.includes('respiratory')) {
    healthConstraints.push('RESPIRATORY_FOG');
  }
  if (lower.includes('bp') || lower.includes('salt') || lower.includes('sodium')) {
    healthConstraints.push('LOW_SODIUM');
  }
  if (lower.includes('diabet') || lower.includes('sugar') || lower.includes('low-gi') || lower.includes('low gi')) {
    healthConstraints.push('DIABETIC_FRIENDLY');
  }
  if (lower.includes('kid') || lower.includes('child') || lower.includes('immunity')) {
    healthConstraints.push('KIDS_IMMUNITY');
  }

  let layoverHours: number | undefined;
  const layoverMatch = lower.match(/(\d+)[\s-]*(?:hr|hour)s?\s*(?:layover|halt|stop)/);
  if (layoverMatch && layoverMatch[1]) {
    layoverHours = Number(layoverMatch[1]);
  }

  return {
    rawQuery,
    cityId,
    ageGroup,
    budgetInr,
    healthConstraints: Array.from(new Set(healthConstraints)),
    preferLightweight: lower.includes('lightweight') || lower.includes('light') || ageGroup === 'SENIOR_60_PLUS',
    requestedNutrition:
      lower.includes('nutrition') || lower.includes('supplement') || healthConstraints.includes('JOINT_CARE'),
    layoverHours,
  };
}

/**
 * Bounded 3-hop BFS traversal over an adjacency-list Knowledge Graph (DynamoDB-compatible).
 */
export function traverseAdjacencySubgraph(params: {
  readonly seedNodeKeys: readonly string[];
  readonly nodesByKey: ReadonlyMap<string, GraphNode>;
  readonly edgesBySourceKey: ReadonlyMap<string, readonly GraphEdge[]>;
  readonly maxHops?: number;
  readonly maxEdgesPerHop?: number;
}): SubgraphRetrievalResult {
  const maxHops = params.maxHops ?? 3;
  const maxEdgesPerHop = params.maxEdgesPerHop ?? 12;

  const visitedKeys = new Set<string>();
  const visitedNodes: GraphNode[] = [];
  const traversedEdges: GraphEdge[] = [];
  const candidateSkus = new Set<string>();
  const candidateNutritionIds = new Set<string>();

  let frontier = [...params.seedNodeKeys];
  let hopDepthReached = 0;

  for (let hop = 0; hop < maxHops && frontier.length > 0; hop += 1) {
    const nextFrontier: string[] = [];
    hopDepthReached = hop + 1;

    for (const sourceKey of frontier) {
      if (!visitedKeys.has(sourceKey)) {
        visitedKeys.add(sourceKey);
        const node = params.nodesByKey.get(sourceKey);
        if (node) {
          visitedNodes.push(node);
          if (node.type === 'GARMENTSKU') {
            candidateSkus.add(node.id);
          } else if (node.type === 'NUTRITIONKIT') {
            candidateNutritionIds.add(node.id);
          }
        }
      }

      const outgoing = [...(params.edgesBySourceKey.get(sourceKey) ?? [])]
        .sort((a, b) => b.weight - a.weight)
        .slice(0, maxEdgesPerHop);

      for (const edge of outgoing) {
        traversedEdges.push(edge);
        if (edge.targetType === 'GARMENTSKU') {
          candidateSkus.add(edge.targetId);
        } else if (edge.targetType === 'NUTRITIONKIT') {
          candidateNutritionIds.add(edge.targetId);
        }

        if (!visitedKeys.has(edge.targetNodeKey)) {
          const targetNode = params.nodesByKey.get(edge.targetNodeKey);
          if (targetNode) {
            visitedKeys.add(edge.targetNodeKey);
            visitedNodes.push(targetNode);
          }
          nextFrontier.push(edge.targetNodeKey);
        }
      }
    }

    frontier = nextFrontier;
  }

  return {
    visitedNodes,
    traversedEdges,
    candidateSkus: Array.from(candidateSkus),
    candidateNutritionIds: Array.from(candidateNutritionIds),
    hopDepthReached,
  };
}

/**
 * Ranks grounded catalog & nutrition items using the 5-term collections scoring formula
 * while applying anti-overbuying guardrails for mild weather or short layovers.
 */
export function rankCollectionsWithGuardrails(params: {
  readonly intent: ParsedConciergeIntent;
  readonly weather: DestinationWeatherContext;
  readonly subgraph: SubgraphRetrievalResult;
  readonly catalogItems: readonly CatalogItem[];
  readonly circularAvailableSkuIds: ReadonlySet<string>;
}): ConciergeRecommendationPlan {
  const { intent, weather, subgraph, catalogItems, circularAvailableSkuIds } = params;
  const maxPurchaseCount = Math.max(1, ...catalogItems.map((c) => c.purchaseCount));

  const isMildWeather = weather.minTempC >= 14;
  const isShortLayover = intent.layoverHours !== undefined && intent.layoverHours < 4;

  const ranked: RankedBundleCandidate[] = [];
  for (const item of catalogItems) {
    const inGraph =
      subgraph.candidateSkus.includes(item.skuId) ||
      subgraph.candidateNutritionIds.includes(item.skuId) ||
      item.climateProfile === weather.climateProfile;

    if (!inGraph) {
      continue;
    }

    let antiOverbuySuppressed = false;
    let suppressionReason: string | undefined;

    if (
      isMildWeather &&
      item.climateProfile === 'SUBZERO_FOG_WINDY' &&
      (item.category === 'OUTERWEAR' || item.weightGrams > 600)
    ) {
      antiOverbuySuppressed = true;
      suppressionReason = `Suppressed heavy sub-zero gear because ${weather.cityId} forecast min is ${weather.minTempC}°C.`;
    } else if (isShortLayover && item.category === 'OUTERWEAR' && item.priceInr > 1500) {
      antiOverbuySuppressed = true;
      suppressionReason = `Suppressed bulky outerwear purchase for short ${intent.layoverHours}h layover.`;
    }

    const weatherMatch = item.climateProfile === weather.climateProfile ? 1.0 : 0.45;
    let ageHealthFit = item.ageGroup === intent.ageGroup || item.ageGroup === 'ALL_AGES' ? 0.85 : 0.4;
    if (intent.preferLightweight && item.weightGrams <= 450) {
      ageHealthFit = Math.min(1.0, ageHealthFit + 0.15);
    }
    if (
      item.category === 'NUTRITION' &&
      intent.healthConstraints.some((hc) => item.tags.includes(hc))
    ) {
      ageHealthFit = 1.0;
    }

    const cityPopularity =
      item.cityId === weather.cityId
        ? Math.min(1.0, item.purchaseCount / maxPurchaseCount)
        : Math.min(0.6, item.purchaseCount / maxPurchaseCount);
    const ratingScore = Math.min(1.0, item.rating / 5);
    const circularAvail = circularAvailableSkuIds.has(item.skuId) ? 1.0 : 0.2;

    const score =
      0.3 * weatherMatch +
      0.25 * ageHealthFit +
      0.2 * cityPopularity +
      0.15 * ratingScore +
      0.1 * circularAvail;

    ranked.push({
      item,
      score,
      breakdown: {
        weatherMatch,
        ageHealthFit,
        cityPopularity,
        ratingScore,
        circularAvail,
      },
      antiOverbuySuppressed,
      suppressionReason,
    });
  }

  ranked.sort((a, b) => b.score - a.score);

  const suppressedItems = ranked.filter((r) => r.antiOverbuySuppressed);
  const eligible = ranked.filter((r) => !r.antiOverbuySuppressed);

  const clothingBundle: RankedBundleCandidate[] = [];
  const nutritionBundle: RankedBundleCandidate[] = [];
  let runningCost = 0;

  for (const candidate of eligible) {
    const effectiveCost = circularAvailableSkuIds.has(candidate.item.skuId)
      ? candidate.item.rentalBasePriceInr
      : candidate.item.priceInr;
    if (runningCost + effectiveCost > intent.budgetInr) {
      continue;
    }
    if (candidate.item.category === 'NUTRITION') {
      if (nutritionBundle.length < 3) {
        nutritionBundle.push(candidate);
        runningCost += effectiveCost;
      }
    } else if (clothingBundle.length < 5) {
      clothingBundle.push(candidate);
      runningCost += effectiveCost;
    }
  }

  const antiOverbuyAdvice = isMildWeather
    ? `Mild forecast (${weather.minTempC}°C–${weather.maxTempC}°C) at ${weather.cityId}: heavy sub-zero down jackets suppressed to prevent overbuying.`
    : isShortLayover
      ? `Short ${intent.layoverHours}h layover detected: prioritized lightweight compact essentials & destination rentals.`
      : `Grounded to ${weather.cityId} (${weather.minTempC}°C, ${weather.visibilityMeters}m visibility) within ₹${intent.budgetInr} budget.`;

  const bedrockPrompt = [
    `You are FogShield Concierge. Recommend ONLY from the grounded GraphRAG items below.`,
    `Traveler request: "${intent.rawQuery}"`,
    `Destination weather (${weather.arrivalDateIso}): ${weather.cityId}, ${weather.minTempC}°C to ${weather.maxTempC}°C, visibility ${weather.visibilityMeters}m, profile ${weather.climateProfile}.`,
    `Budget ceiling: ₹${intent.budgetInr}. Age group: ${intent.ageGroup}. Health: ${intent.healthConstraints.join(', ') || 'None'}.`,
    `Anti-overbuy rule: ${antiOverbuyAdvice}`,
    `Selected clothing: ${clothingBundle.map((c) => `${c.item.title} (₹${c.item.rentalBasePriceInr} rent / ₹${c.item.priceInr} buy)`).join('; ') || 'None'}.`,
    `Selected nutrition: ${nutritionBundle.map((n) => `${n.item.title} (₹${n.item.priceInr})`).join('; ') || 'None'}.`,
  ].join('\n');

  return {
    intent,
    weather,
    subgraph,
    clothingBundle,
    nutritionBundle,
    suppressedItems,
    totalBundleCostInr: runningCost,
    antiOverbuyAdvice,
    bedrockPrompt,
  };
}
