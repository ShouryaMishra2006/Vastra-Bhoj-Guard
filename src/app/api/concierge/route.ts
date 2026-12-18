import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Keys } from '@/server/domain/keys';
import {
  parseConciergeIntent,
  rankCollectionsWithGuardrails,
  traverseAdjacencySubgraph,
} from '@/server/engines/graph-rag';
import {
  WinterWeatherVisibilityAdapter,
  invokeBedrockConcierge,
} from '@/server/repositories/aws-clients';
import { getServerContainer } from '@/server/runtime';

const ConciergeSchema = z.object({
  query: z.string().min(3).max(500),
  arrivalDateIso: z.string().optional(),
  overrideCityId: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const parsed = ConciergeSchema.parse(await req.json());
    const container = await getServerContainer();

    const rawIntent = parseConciergeIntent(parsed.query);
    const intent = parsed.overrideCityId
      ? { ...rawIntent, cityId: parsed.overrideCityId.toUpperCase() }
      : rawIntent;

    const arrivalDateIso =
      parsed.arrivalDateIso || new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
    const weather = await new WinterWeatherVisibilityAdapter().getForecast(intent.cityId, arrivalDateIso);

    const seedKeys = [
      Keys.graphNodePk('CITY', intent.cityId),
      Keys.graphNodePk('CLIMATEPROFILE', weather.climateProfile),
      Keys.graphNodePk('AGEGROUP', intent.ageGroup),
      ...intent.healthConstraints.map((hc) => Keys.graphNodePk('HEALTHCONSTRAINT', hc)),
    ];

    const { nodesByKey, edgesBySourceKey } = await container.cbrGraphRepo.loadAdjacencyNeighborhood(
      seedKeys,
      3,
    );
    const subgraph = traverseAdjacencySubgraph({
      seedNodeKeys: seedKeys,
      nodesByKey,
      edgesBySourceKey,
    });

    const [generalItems, cityItems, mildItems, zoneUnits] = await Promise.all([
      container.catalogRepo.queryGeneralCatalog({ climateProfile: 'SUBZERO_FOG_WINDY', limit: 50 }),
      container.catalogRepo.queryCityCatalog({
        climateProfile: weather.climateProfile,
        cityId: intent.cityId,
        limit: 50,
      }),
      container.catalogRepo.queryGeneralCatalog({ climateProfile: 'MILD_WINTER_DRY', limit: 50 }),
      container.circularRepo.listInventoryByZone(intent.cityId, 'AVAILABLE'),
    ]);

    const deduped = new Map(generalItems.map((i) => [i.itemId, i]));
    for (const ci of [...cityItems, ...mildItems]) {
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

    const fallbackSummary = `Weather-matched winter plan for ${weather.cityName} on ${weather.arrivalDateIso} (${weather.minTempC}°C to ${weather.maxTempC}°C, visibility ${weather.visibilityMeters}m): ${plan.clothingBundle.length} clothing picks + ${plan.nutritionBundle.length} warming nutrition kits totaling ₹${plan.totalBundleCostInr}. ${plan.antiOverbuyAdvice}`;
    const llm = await invokeBedrockConcierge(plan.bedrockPrompt, fallbackSummary);

    return NextResponse.json({
      ok: true,
      plan,
      narrative: llm.narrative,
      llmProvider: llm.provider,
      weatherDataSource: weather.dataSource,
      cityName: weather.cityName,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Concierge error';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
