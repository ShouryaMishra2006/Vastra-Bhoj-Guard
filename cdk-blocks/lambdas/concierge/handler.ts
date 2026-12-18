import { Keys } from '../../../src/server/domain/keys';
import {
  parseConciergeIntent,
  rankCollectionsWithGuardrails,
  traverseAdjacencySubgraph,
} from '../../../src/server/engines/graph-rag';
import {
  WinterWeatherVisibilityAdapter,
  invokeBedrockConcierge,
} from '../../../src/server/repositories/aws-clients';
import { getServerContainer } from '../../../src/server/runtime';

export async function handler(event: { readonly query: string; readonly arrivalDateIso?: string }) {
  const container = await getServerContainer();
  const intent = parseConciergeIntent(event.query || '');
  const weather = await new WinterWeatherVisibilityAdapter().getForecast(
    intent.cityId,
    event.arrivalDateIso || new Date(Date.now() + 86400_000).toISOString().slice(0, 10),
  );

  const seedKeys = [
    Keys.graphNodePk('CITY', intent.cityId),
    Keys.graphNodePk('CLIMATEPROFILE', weather.climateProfile),
    Keys.graphNodePk('AGEGROUP', intent.ageGroup),
    ...intent.healthConstraints.map((hc) => Keys.graphNodePk('HEALTHCONSTRAINT', hc)),
  ];

  const { nodesByKey, edgesBySourceKey } = await container.cbrGraphRepo.loadAdjacencyNeighborhood(seedKeys, 3);
  const subgraph = traverseAdjacencySubgraph({ seedNodeKeys: seedKeys, nodesByKey, edgesBySourceKey });

  const [generalItems, cityItems, zoneUnits] = await Promise.all([
    container.catalogRepo.queryGeneralCatalog({ climateProfile: weather.climateProfile, limit: 20 }),
    container.catalogRepo.queryCityCatalog({
      climateProfile: weather.climateProfile,
      cityId: intent.cityId,
      limit: 20,
    }),
    container.circularRepo.listInventoryByZone(intent.cityId, 'AVAILABLE'),
  ]);

  const deduped = new Map(generalItems.map((i) => [i.itemId, i]));
  for (const ci of cityItems) {
    deduped.set(ci.itemId, ci);
  }
  const circularSkus = new Set(zoneUnits.map((u) => u.skuId));

  const plan = rankCollectionsWithGuardrails({
    intent,
    weather,
    subgraph,
    catalogItems: Array.from(deduped.values()),
    circularAvailableSkuIds: circularSkus,
  });

  const fallbackNarrative = `For ${weather.cityId} (${weather.minTempC}°C to ${weather.maxTempC}°C, ${weather.visibilityMeters}m visibility), we grounded ${plan.clothingBundle.length} clothing items and ${plan.nutritionBundle.length} nutrition kits totaling ₹${plan.totalBundleCostInr}. ${plan.antiOverbuyAdvice}`;
  const llm = await invokeBedrockConcierge(plan.bedrockPrompt, fallbackNarrative);

  return {
    statusCode: 200,
    body: { ...plan, narrative: llm.narrative, llmProvider: llm.provider },
  };
}
