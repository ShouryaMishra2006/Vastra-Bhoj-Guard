import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Keys } from '../../src/server/domain/keys';
import {
  parseConciergeIntent,
  rankCollectionsWithGuardrails,
  traverseAdjacencySubgraph,
  type GraphEdge,
  type GraphNode,
} from '../../src/server/engines/graph-rag';
import {
  SEED_CATALOG_ITEMS,
  SEED_GRAPH_EDGES,
  SEED_GRAPH_NODES,
} from '../../src/server/repositories/seed-data';

describe('Graph Advanced RAG & Collections Concierge', () => {
  const nodesByKey = new Map<string, GraphNode>(SEED_GRAPH_NODES.map((n) => [n.nodeKey, n]));
  const edgesBySourceKey = new Map<string, GraphEdge[]>();
  for (const edge of SEED_GRAPH_EDGES) {
    const list = edgesBySourceKey.get(edge.sourceNodeKey) ?? [];
    list.push(edge);
    edgesBySourceKey.set(edge.sourceNodeKey, list);
  }

  it('extracts senior, destination, budget & joint-nutrition intent and grounds via 3-hop subgraph', () => {
    const intent = parseConciergeIntent(
      'Warm lightweight layers for a 68-year-old going to Manali in sub-zero fog under ₹2,500, plus joint-friendly nutrition',
    );
    assert.equal(intent.cityId, 'MANALI');
    assert.equal(intent.ageGroup, 'SENIOR_60_PLUS');
    assert.equal(intent.budgetInr, 2500);
    assert.ok(intent.healthConstraints.includes('JOINT_CARE'));
    assert.equal(intent.preferLightweight, true);
    assert.equal(intent.requestedNutrition, true);

    const seedNodeKeys = [
      Keys.graphNodePk('CITY', intent.cityId),
      Keys.graphNodePk('AGEGROUP', intent.ageGroup),
      Keys.graphNodePk('HEALTHCONSTRAINT', 'JOINT_CARE'),
    ];
    const subgraph = traverseAdjacencySubgraph({ seedNodeKeys, nodesByKey, edgesBySourceKey });
    assert.ok(subgraph.candidateSkus.includes('SKU-DOWN-LT-01'));
    assert.ok(subgraph.candidateNutritionIds.includes('SKU-NUTRI-JOINT-01'));

    const plan = rankCollectionsWithGuardrails({
      intent,
      weather: {
        cityId: 'MANALI',
        arrivalDateIso: '2026-12-20',
        minTempC: -3,
        maxTempC: 5,
        visibilityMeters: 40,
        climateProfile: 'SUBZERO_FOG_WINDY',
      },
      subgraph,
      catalogItems: SEED_CATALOG_ITEMS,
      circularAvailableSkuIds: new Set(['SKU-DOWN-LT-01']),
    });

    assert.ok(plan.clothingBundle.length > 0);
    assert.ok(plan.nutritionBundle.length > 0);
    assert.ok(plan.totalBundleCostInr <= 2500);
  });

  it('suppresses heavy sub-zero outerwear during mild weather and short layovers (anti-overbuying)', () => {
    const intent = parseConciergeIntent('Jacket for a 3-hour layover in Mumbai under ₹2,500');
    assert.equal(intent.layoverHours, 3);

    const subgraph = traverseAdjacencySubgraph({
      seedNodeKeys: [Keys.graphNodePk('CITY', 'MANALI')],
      nodesByKey,
      edgesBySourceKey,
    });

    const plan = rankCollectionsWithGuardrails({
      intent,
      weather: {
        cityId: 'MUMBAI',
        arrivalDateIso: '2026-12-20',
        minTempC: 19,
        maxTempC: 29,
        visibilityMeters: 2000,
        climateProfile: 'MILD_WINTER_DRY',
      },
      subgraph,
      catalogItems: SEED_CATALOG_ITEMS,
      circularAvailableSkuIds: new Set(),
    });

    assert.ok(plan.suppressedItems.some((s) => s.item.skuId === 'SKU-DOWN-LT-01'));
  });
});
