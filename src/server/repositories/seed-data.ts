import type { CatalogItem, CorridorHazard, DestinationReview, GearInventoryUnit } from '../domain/types';
import { Keys } from '../domain/keys';
import type { DegradationCaseRecord } from '../engines/cbr-degradation';
import type { GraphEdge, GraphNode } from '../engines/graph-rag';
import { BhojGuardRepository } from './bhojguard-repo';
import { CatalogRepository } from './catalog-repo';
import { evaluateFoodSafety } from '../engines/bhojguard';
import { CbrAndGraphRepository } from './cbr-graph-repo';
import { CircularEconomyRepository } from './circular-repo';
import { TableNames, type IDynamoStore } from './dynamo-store';
import { FamilyRepository } from './family-repo';
import { FogLogisticsRepository } from './fog-logistics-repo';

export const SEED_CATALOG_ITEMS: readonly CatalogItem[] = [
  {
    itemId: 'ITEM-MANALI-DOWN-01',
    skuId: 'SKU-DOWN-LT-01',
    title: 'Himalayan FeatherLite 800-Fill Senior Parka',
    description: 'Ultra-lightweight 390g windproof subzero parka with high-visibility fog trim and easy magnetic zipper.',
    category: 'OUTERWEAR',
    fabricType: 'DOWN_800',
    climateProfile: 'SUBZERO_FOG_WINDY',
    ageGroup: 'SENIOR_60_PLUS',
    cityId: 'MANALI',
    priceInr: 2350,
    rentalBasePriceInr: 680,
    floorPriceCapInr: 470,
    rating: 4.92,
    purchaseCount: 412,
    weightGrams: 390,
    tags: ['lightweight', 'subzero', 'fog', 'senior', 'parka'],
  },
  {
    itemId: 'ITEM-BATA-BOOTS-01',
    skuId: 'SKU-BATA-TREK-01',
    title: 'Bata Snow Trek Anti-Slip Boots',
    description: 'Bata insulated waterproof snow trek boots with ice-grip sole for Manali & Shimla black-ice paths.',
    category: 'FOOTWEAR',
    fabricType: 'HARDSHELL_GORE',
    climateProfile: 'SUBZERO_FOG_WINDY',
    ageGroup: 'ALL_AGES',
    cityId: 'MANALI',
    priceInr: 1890,
    rentalBasePriceInr: 490,
    floorPriceCapInr: 378,
    rating: 4.86,
    purchaseCount: 538,
    weightGrams: 620,
    tags: ['bata', 'snow', 'trek', 'boots', 'anti-slip'],
  },
  {
    itemId: 'ITEM-MERINO-BASE-01',
    skuId: 'SKU-MERINO-BASE-01',
    title: 'Kinnaur Merino Thermal Base Layer Set',
    description: 'Breathable soft merino wool base layer designed for senior joint warmth without heavy bulk.',
    category: 'MID_LAYER',
    fabricType: 'WOOL_MERINO',
    climateProfile: 'SUBZERO_FOG_WINDY',
    ageGroup: 'SENIOR_60_PLUS',
    cityId: 'MANALI',
    priceInr: 1150,
    rentalBasePriceInr: 340,
    floorPriceCapInr: 175,
    rating: 4.81,
    purchaseCount: 295,
    weightGrams: 260,
    tags: ['merino', 'thermal', 'lightweight', 'joint', 'senior'],
  },
  {
    itemId: 'ITEM-NUTRITION-JOINT-01',
    skuId: 'SKU-NUTRI-JOINT-01',
    title: 'JointCare Warm Ginger-Turmeric & Vitamin D3 Winter Kit',
    description: 'Low-sodium joint-friendly hot hydration sachets, magnesium, and D3 pack for cold mountain travel.',
    category: 'NUTRITION',
    fabricType: 'WOOL_MERINO',
    climateProfile: 'SUBZERO_FOG_WINDY',
    ageGroup: 'SENIOR_60_PLUS',
    cityId: 'MANALI',
    priceInr: 420,
    rentalBasePriceInr: 420,
    floorPriceCapInr: 420,
    rating: 4.9,
    purchaseCount: 364,
    weightGrams: 180,
    tags: ['nutrition', 'JOINT_CARE', 'LOW_SODIUM', 'RESPIRATORY_FOG', 'senior'],
  },
  {
    itemId: 'ITEM-FOG-GLOVES-01',
    skuId: 'SKU-GLOVE-TOUCH-01',
    title: 'NH-27 Thermal Fleece Touchscreen Gloves',
    description: 'Reflective fog-safe thermal fleece gloves with anti-slip palm for cab & train transfers.',
    category: 'ACCESSORY',
    fabricType: 'THERMAL_FLEECE',
    climateProfile: 'MILD_WINTER_DRY',
    ageGroup: 'ALL_AGES',
    cityId: 'NEW_DELHI',
    priceInr: 640,
    rentalBasePriceInr: 190,
    floorPriceCapInr: 120,
    rating: 4.68,
    purchaseCount: 620,
    weightGrams: 120,
    tags: ['gloves', 'thermal', 'fleece', 'fog', 'lightweight'],
  },
  {
    itemId: 'ITEM-DELHI-FLEECE-01',
    skuId: 'SKU-FLEECE-MILD-01',
    title: 'Yamuna Mist Lightweight Travel Fleece',
    description: 'Compact 310g zip fleece ideal for mild winter mornings and short New Delhi station layovers.',
    category: 'MID_LAYER',
    fabricType: 'THERMAL_FLEECE',
    climateProfile: 'MILD_WINTER_DRY',
    ageGroup: 'ALL_AGES',
    cityId: 'NEW_DELHI',
    priceInr: 980,
    rentalBasePriceInr: 280,
    floorPriceCapInr: 150,
    rating: 4.74,
    purchaseCount: 485,
    weightGrams: 310,
    tags: ['fleece', 'lightweight', 'mild', 'delhi'],
  },
];

export const SEED_DEGRADATION_CASES: readonly DegradationCaseRecord[] = [
  {
    caseId: 'CASE-DOWN-001',
    fabricType: 'DOWN_800',
    monthsUsed: 8,
    tripCount: 4,
    climateSeverity: 1.0,
    s3ProofInspectionScore: 0.88,
    observedDegradationRatio: 0.19,
    createdAtMs: 1765000000000,
  },
  {
    caseId: 'CASE-DOWN-002',
    fabricType: 'DOWN_800',
    monthsUsed: 18,
    tripCount: 9,
    climateSeverity: 1.0,
    s3ProofInspectionScore: 0.72,
    observedDegradationRatio: 0.34,
    createdAtMs: 1765100000000,
  },
  {
    caseId: 'CASE-DOWN-003',
    fabricType: 'DOWN_800',
    monthsUsed: 30,
    tripCount: 16,
    climateSeverity: 0.6,
    s3ProofInspectionScore: 0.55,
    observedDegradationRatio: 0.49,
    createdAtMs: 1765200000000,
  },
  {
    caseId: 'CASE-GORE-001',
    fabricType: 'HARDSHELL_GORE',
    monthsUsed: 12,
    tripCount: 6,
    climateSeverity: 1.0,
    s3ProofInspectionScore: 0.85,
    observedDegradationRatio: 0.22,
    createdAtMs: 1765300000000,
  },
  {
    caseId: 'CASE-FLEECE-001',
    fabricType: 'THERMAL_FLEECE',
    monthsUsed: 10,
    tripCount: 5,
    climateSeverity: 0.3,
    s3ProofInspectionScore: 0.8,
    observedDegradationRatio: 0.25,
    createdAtMs: 1765400000000,
  },
];

export const SEED_GRAPH_NODES: readonly GraphNode[] = [
  { nodeKey: Keys.graphNodePk('CITY', 'MANALI'), type: 'CITY', id: 'MANALI', label: 'Manali (Himachal)', attributes: { elevationM: 2050 } },
  { nodeKey: Keys.graphNodePk('CITY', 'NEW_DELHI'), type: 'CITY', id: 'NEW_DELHI', label: 'New Delhi', attributes: { elevationM: 216 } },
  { nodeKey: Keys.graphNodePk('CLIMATEPROFILE', 'SUBZERO_FOG_WINDY'), type: 'CLIMATEPROFILE', id: 'SUBZERO_FOG_WINDY', label: 'Sub-Zero Fog & Wind', attributes: { minTempC: -5 } },
  { nodeKey: Keys.graphNodePk('CLIMATEPROFILE', 'MILD_WINTER_DRY'), type: 'CLIMATEPROFILE', id: 'MILD_WINTER_DRY', label: 'Mild Winter Dry', attributes: { minTempC: 6 } },
  { nodeKey: Keys.graphNodePk('AGEGROUP', 'SENIOR_60_PLUS'), type: 'AGEGROUP', id: 'SENIOR_60_PLUS', label: 'Senior Travelers (60+)', attributes: { maxGarmentWeightG: 450 } },
  { nodeKey: Keys.graphNodePk('HEALTHCONSTRAINT', 'JOINT_CARE'), type: 'HEALTHCONSTRAINT', id: 'JOINT_CARE', label: 'Joint Comfort & Warmth', attributes: {} },
  { nodeKey: Keys.graphNodePk('FABRICTECH', 'DOWN_800_LIGHT'), type: 'FABRICTECH', id: 'DOWN_800_LIGHT', label: '800-Fill Ultra-Light Down', attributes: { warmthToWeight: 9.5 } },
  { nodeKey: Keys.graphNodePk('GARMENTSKU', 'SKU-DOWN-LT-01'), type: 'GARMENTSKU', id: 'SKU-DOWN-LT-01', label: 'Himalayan FeatherLite 800-Fill Senior Parka', attributes: {} },
  { nodeKey: Keys.graphNodePk('GARMENTSKU', 'SKU-BATA-TREK-01'), type: 'GARMENTSKU', id: 'SKU-BATA-TREK-01', label: 'Bata Snow Trek Anti-Slip Boots', attributes: {} },
  { nodeKey: Keys.graphNodePk('GARMENTSKU', 'SKU-MERINO-BASE-01'), type: 'GARMENTSKU', id: 'SKU-MERINO-BASE-01', label: 'Kinnaur Merino Thermal Base Layer Set', attributes: {} },
  { nodeKey: Keys.graphNodePk('NUTRITIONKIT', 'SKU-NUTRI-JOINT-01'), type: 'NUTRITIONKIT', id: 'SKU-NUTRI-JOINT-01', label: 'JointCare Warm Ginger-Turmeric & Vitamin D3 Winter Kit', attributes: {} },
];

export const SEED_GRAPH_EDGES: readonly GraphEdge[] = [
  {
    sourceNodeKey: Keys.graphNodePk('CITY', 'MANALI'),
    edgeKey: Keys.graphEdgeSk('HAS_FORECAST_PROFILE', 'CLIMATEPROFILE', 'SUBZERO_FOG_WINDY'),
    relation: 'HAS_FORECAST_PROFILE',
    targetNodeKey: Keys.graphNodePk('CLIMATEPROFILE', 'SUBZERO_FOG_WINDY'),
    targetType: 'CLIMATEPROFILE',
    targetId: 'SUBZERO_FOG_WINDY',
    weight: 0.98,
    reason: 'Winter sub-zero fog along Manali & Kullu valley.',
  },
  {
    sourceNodeKey: Keys.graphNodePk('CLIMATEPROFILE', 'SUBZERO_FOG_WINDY'),
    edgeKey: Keys.graphEdgeSk('REQUIRES_TECH', 'FABRICTECH', 'DOWN_800_LIGHT'),
    relation: 'REQUIRES_TECH',
    targetNodeKey: Keys.graphNodePk('FABRICTECH', 'DOWN_800_LIGHT'),
    targetType: 'FABRICTECH',
    targetId: 'DOWN_800_LIGHT',
    weight: 0.95,
    reason: 'High thermal loft at minimal shoulder weight.',
  },
  {
    sourceNodeKey: Keys.graphNodePk('FABRICTECH', 'DOWN_800_LIGHT'),
    edgeKey: Keys.graphEdgeSk('SUITED_FOR', 'GARMENTSKU', 'SKU-DOWN-LT-01'),
    relation: 'SUITED_FOR',
    targetNodeKey: Keys.graphNodePk('GARMENTSKU', 'SKU-DOWN-LT-01'),
    targetType: 'GARMENTSKU',
    targetId: 'SKU-DOWN-LT-01',
    weight: 0.96,
    reason: '390g senior-friendly parka with magnetic closures.',
  },
  {
    sourceNodeKey: Keys.graphNodePk('AGEGROUP', 'SENIOR_60_PLUS'),
    edgeKey: Keys.graphEdgeSk('BENEFITS_FROM', 'GARMENTSKU', 'SKU-MERINO-BASE-01'),
    relation: 'BENEFITS_FROM',
    targetNodeKey: Keys.graphNodePk('GARMENTSKU', 'SKU-MERINO-BASE-01'),
    targetType: 'GARMENTSKU',
    targetId: 'SKU-MERINO-BASE-01',
    weight: 0.92,
    reason: 'Soft merino insulation protects knees and shoulders.',
  },
  {
    sourceNodeKey: Keys.graphNodePk('GARMENTSKU', 'SKU-DOWN-LT-01'),
    edgeKey: Keys.graphEdgeSk('PAIRS_WITH', 'GARMENTSKU', 'SKU-BATA-TREK-01'),
    relation: 'PAIRS_WITH',
    targetNodeKey: Keys.graphNodePk('GARMENTSKU', 'SKU-BATA-TREK-01'),
    targetType: 'GARMENTSKU',
    targetId: 'SKU-BATA-TREK-01',
    weight: 0.89,
    reason: 'Anti-slip soles prevent falls on black-ice walkways.',
  },
  {
    sourceNodeKey: Keys.graphNodePk('HEALTHCONSTRAINT', 'JOINT_CARE'),
    edgeKey: Keys.graphEdgeSk('MITIGATED_BY', 'NUTRITIONKIT', 'SKU-NUTRI-JOINT-01'),
    relation: 'MITIGATED_BY',
    targetNodeKey: Keys.graphNodePk('NUTRITIONKIT', 'SKU-NUTRI-JOINT-01'),
    targetType: 'NUTRITIONKIT',
    targetId: 'SKU-NUTRI-JOINT-01',
    weight: 0.97,
    reason: 'Warm anti-inflammatory turmeric-ginger + D3 joint support.',
  },
];

export const SEED_INVENTORY_UNITS: readonly GearInventoryUnit[] = [
  {
    unitId: 'UNIT-MANALI-001',
    skuId: 'SKU-DOWN-LT-01',
    title: 'Himalayan FeatherLite 800-Fill Senior Parka',
    cityZone: 'MANALI',
    fabricType: 'DOWN_800',
    status: 'AVAILABLE',
    cycleCount: 0,
    originalPriceInr: 2350,
    currentRentalPriceInr: 680,
    floorPriceCapInr: 470,
    sanitizationFeeInr: 40,
    version: 1,
    updatedAtMs: 1765500000000,
  },
  {
    unitId: 'UNIT-MANALI-002',
    skuId: 'SKU-DOWN-LT-01',
    title: 'Himalayan FeatherLite 800-Fill Senior Parka (Cycle 1 Circular)',
    cityZone: 'MANALI',
    fabricType: 'DOWN_800',
    status: 'AVAILABLE',
    cycleCount: 1,
    originalPriceInr: 2350,
    currentRentalPriceInr: 530,
    floorPriceCapInr: 470,
    sanitizationFeeInr: 40,
    version: 1,
    updatedAtMs: 1765500000000,
  },
  {
    unitId: 'UNIT-MANALI-003',
    skuId: 'SKU-BATA-TREK-01',
    title: 'Bata Snow Trek Anti-Slip Boots',
    cityZone: 'MANALI',
    fabricType: 'HARDSHELL_GORE',
    status: 'AVAILABLE',
    cycleCount: 0,
    originalPriceInr: 1890,
    currentRentalPriceInr: 490,
    floorPriceCapInr: 378,
    sanitizationFeeInr: 35,
    version: 1,
    updatedAtMs: 1765500000000,
  },
  {
    unitId: 'UNIT-NDLS-001',
    skuId: 'SKU-FLEECE-MILD-01',
    title: 'Yamuna Mist Lightweight Travel Fleece',
    cityZone: 'NEW_DELHI',
    fabricType: 'THERMAL_FLEECE',
    status: 'AVAILABLE',
    cycleCount: 0,
    originalPriceInr: 980,
    currentRentalPriceInr: 280,
    floorPriceCapInr: 150,
    sanitizationFeeInr: 30,
    version: 1,
    updatedAtMs: 1765500000000,
  },
];

export async function seedDatabase(store: IDynamoStore): Promise<void> {
  const catalogRepo = new CatalogRepository(store);
  const cbrGraphRepo = new CbrAndGraphRepository(store);
  const circularRepo = new CircularEconomyRepository(store);
  const familyRepo = new FamilyRepository(store);
  const fogRepo = new FogLogisticsRepository(store);

  for (const item of SEED_CATALOG_ITEMS) {
    await catalogRepo.upsertCatalogItem(item);
  }

  for (const c of SEED_DEGRADATION_CASES) {
    await store.put(TableNames.degradationCases, {
      PK: Keys.cbrFabricPk(c.fabricType),
      SK: Keys.cbrCaseSk(c.s3ProofInspectionScore, c.caseId),
      ...c,
    });
  }

  for (const node of SEED_GRAPH_NODES) {
    await cbrGraphRepo.upsertNode(node);
  }
  for (const edge of SEED_GRAPH_EDGES) {
    await cbrGraphRepo.upsertEdge(edge);
  }

  for (const unit of SEED_INVENTORY_UNITS) {
    await circularRepo.upsertInventoryUnit(unit);
  }

  const nowMs = Date.now();
  const reviews: DestinationReview[] = [
    {
      reviewId: 'REV-MANALI-1',
      itemId: 'ITEM-MANALI-DOWN-01',
      cityId: 'MANALI',
      userSub: 'demo-senior-01',
      authorName: 'Ramesh Verma (68, Lucknow)',
      rating: 5.0,
      comment: 'Picked up right at Mall Road hotel after our delayed train. Feather-light and zero cold wind!',
      climateExperienced: 'SUBZERO_FOG_WINDY',
      createdAtMs: nowMs - 3600_000,
    },
    {
      reviewId: 'REV-MANALI-2',
      itemId: 'ITEM-BATA-BOOTS-01',
      cityId: 'MANALI',
      userSub: 'demo-family-02',
      authorName: 'Ananya Sharma',
      rating: 4.8,
      comment: 'Bata Snow Trek boots saved us on black ice near Solang. Returned at checkout for ₹35 cleaning fee.',
      climateExperienced: 'SUBZERO_FOG_WINDY',
      createdAtMs: nowMs - 7200_000,
    },
  ];
  for (const rev of reviews) {
    await store.put(TableNames.destinationReviews, {
      PK: Keys.reviewCityPk(rev.cityId),
      SK: Keys.reviewSk(rev.createdAtMs, rev.reviewId),
      GSI1_PK: Keys.reviewItemCityGsiPk(rev.itemId, rev.cityId),
      GSI1_SK: Keys.reviewSk(rev.createdAtMs, rev.reviewId),
      ...rev,
    });
  }

  // Seed a demo user's family group, active hazard, and local re-route demo order
  const demoUser = 'demo-traveler-sub';
  const existingGroups = await familyRepo.listGroupsForUser(demoUser);
  if (existingGroups.length === 0) {
    await familyRepo.createGroup({
      groupId: 'GRP-VERMA-FAMILY',
      groupName: 'Verma & Tiwari Winter Yatra',
      ownerSub: demoUser,
      ownerName: 'Aarav Verma',
      ownerEmail: 'aarav@vastrabhojguard.in',
      nowMs,
    });
  }

  // Seed an active < 50m fog hazard on GKP-NDLS-NH27
  const existingHazards = await fogRepo.listActiveHazards('GKP-NDLS-NH27');
  if (existingHazards.length === 0) {
    const demoHazard: CorridorHazard = {
      hazardId: 'HAZ-NH27-FOG-1',
      corridorId: 'GKP-NDLS-NH27',
      hazardType: 'DENSE_FOG_BLACKSPOT',
      severity: 'CRITICAL',
      description: 'Visibility dropped to 28m near Barabanki - NH-27 outer signal approach; 3 trains queued.',
      penaltyMin: 20,
      visibilityMeters: 28,
      reportedByUserSub: demoUser,
      reportedAtMs: nowMs - 600_000,
      expiresAt: Math.floor(nowMs / 1000) + 14400,
    };
    await fogRepo.reportHazard(demoHazard, 'SEED-HAZ-1');
  }

  // Seed an active awaiting-dispatch order in MANALI for local re-routing bridge demo
  const awaiting = await fogRepo.listAwaitingOrdersInZoneSku('MANALI', 'SKU-DOWN-LT-01');
  if (awaiting.length === 0) {
    await store.put(TableNames.activeZoneOrders, {
      PK: Keys.zoneOrderPk('MANALI', 'SKU-DOWN-LT-01'),
      SK: Keys.zoneOrderSk('ORD-AWAITING-902'),
      GSI1_PK: Keys.zoneOrderUserGsiPk('student-traveler-sub'),
      GSI1_SK: Keys.zoneOrderUserGsiSk(nowMs, 'ORD-AWAITING-902'),
      orderId: 'ORD-AWAITING-902',
      userSub: 'student-traveler-sub',
      cityZone: 'MANALI',
      skuId: 'SKU-DOWN-LT-01',
      unitId: 'PENDING_ASSIGNMENT',
      status: 'AWAITING_DISPATCH',
      paidAmountInr: 530,
      sanitizationFeeInr: 40,
      deliverySlot: {
        slotStartMs: nowMs + 7200_000,
        slotEndMs: nowMs + 10800_000,
        locationName: 'Old Manali Hostel Hub',
        shiftedByDelayMin: 0,
      },
      riderName: 'Pending Hub Rider',
      riderPhone: '+91-98100-55001',
      milestones: [{ label: 'Awaiting local dispatch unit in MANALI zone', timestampMs: nowMs }],
      version: 1,
      updatedAtMs: nowMs,
    });
  }

  // Seed BhojGuard festive food-safety batches
  const bhojguardRepo = new BhojGuardRepository(store);
  const existingBatches = await bhojguardRepo.listRecentBatches();
  if (existingBatches.length === 0) {
    const paneerAssessment = evaluateFoodSafety({
      foodClass: 'DAIRY_PANEER',
      containerDepth: 'SHALLOW',
      hoursUnrefrigerated: 1.5,
      pickupEtaMinutes: 30,
      ambientTempC: 12.0,
    });
    await bhojguardRepo.saveBatch({
      batchId: 'BATCH-SHAADI-PANEER-01',
      eventTitle: 'Gorakhpur Civil Lines Wedding — Shahi Paneer Tray',
      cityId: 'GORAKHPUR',
      foodClass: 'DAIRY_PANEER',
      servingsCount: 95,
      status: 'OPEN',
      verdict: paneerAssessment.verdict,
      remainingSafeMinutes: paneerAssessment.remainingSafeMinutes,
      workflowState: 'WAITING_FOR_NGO_CLAIM',
      assessment: paneerAssessment,
      version: 1,
      updatedAtMs: nowMs,
    });

    const riceAssessment = evaluateFoodSafety({
      foodClass: 'COOKED_RICE',
      containerDepth: 'DEEP',
      hoursUnrefrigerated: 2.5,
      pickupEtaMinutes: 25,
      ambientTempC: 13.0,
    });
    await bhojguardRepo.saveBatch({
      batchId: 'BATCH-SHAADI-RICE-02',
      eventTitle: 'New Delhi Banquet — Jeera Pulao Degchi',
      cityId: 'NEW_DELHI',
      foodClass: 'COOKED_RICE',
      servingsCount: 120,
      status: 'COMPOST_BIOGAS',
      verdict: riceAssessment.verdict,
      remainingSafeMinutes: riceAssessment.remainingSafeMinutes,
      workflowState: 'DIRECT_COMPOST',
      assessment: riceAssessment,
      version: 1,
      updatedAtMs: nowMs - 60_000,
    });
  }
}
