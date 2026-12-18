/**
 * Zero-padded lexicographical sort key and partition key builders.
 * Pure TypeScript, zero external dependencies.
 */

export function zeroPad(value: number, width: number): string {
  const safe = Math.max(0, Math.round(value));
  const raw = String(safe);
  return raw.length >= width ? raw : raw.padStart(width, '0');
}

/** Rating in [0, 5] scaled by 100 -> 4 digits (e.g., 4.85 -> "0485"). */
export function padRating(rating: number): string {
  const clamped = Math.min(5, Math.max(0, rating));
  return zeroPad(Math.round(clamped * 100), 4);
}

/** INR price -> 8 digits (e.g., 2499 -> "00002499"). */
export function padPrice(priceInr: number): string {
  return zeroPad(priceInr, 8);
}

/** Purchase/rental count -> 7 digits (e.g., 142 -> "0000142"). */
export function padCount(count: number): string {
  return zeroPad(count, 7);
}

/** Epoch milliseconds timestamp -> 14 digits (e.g., "01797365714000"). */
export function padTimestamp(epochMs: number): string {
  return zeroPad(epochMs, 14);
}

/** Rental cycle count -> 3 digits (e.g., 0 -> "000", 2 -> "002"). */
export function padCycle(cycleCount: number): string {
  return zeroPad(cycleCount, 3);
}

/** CBR quality score in [0, 1] scaled by 1000 -> 4 digits (e.g., 0.842 -> "0842"). */
export function padScore(score: number): string {
  const clamped = Math.min(1, Math.max(0, score));
  return zeroPad(Math.round(clamped * 1000), 4);
}

export const Keys = {
  familyGroupSk: (groupId: string) => `GROUP#${groupId}`,
  familyGroupPk: (groupId: string) => `GROUP#${groupId}`,
  familyMemberSk: (userSub: string) => `MEMBER#${userSub}`,

  generalCatalogSk: (rating: number, itemId: string) => `${padRating(rating)}#${itemId}`,
  generalCatalogGsiPk: (climate: string, ageGroup: string) => `${climate}#${ageGroup}`,
  generalCatalogGsiSk: (rating: number, priceInr: number, itemId: string) =>
    `${padRating(rating)}#${padPrice(priceInr)}#${itemId}`,

  cityCatalogPk: (climate: string, cityId: string) => `${climate}#${cityId.toUpperCase()}`,
  cityCatalogSk: (purchaseCount: number, itemId: string) => `${padCount(purchaseCount)}#${itemId}`,
  cityCatalogGsiPk: (climate: string, cityId: string, ageGroup: string) =>
    `${climate}#${cityId.toUpperCase()}#${ageGroup}`,
  cityCatalogGsiSk: (purchaseCount: number, priceInr: number, itemId: string) =>
    `${padCount(purchaseCount)}#${padPrice(priceInr)}#${itemId}`,

  reviewCityPk: (cityId: string) => `CITY#${cityId.toUpperCase()}`,
  reviewSk: (createdAtMs: number, reviewId: string) => `${padTimestamp(createdAtMs)}#${reviewId}`,
  reviewItemCityGsiPk: (itemId: string, cityId: string) =>
    `ITEM#${itemId}#CITY#${cityId.toUpperCase()}`,

  tokenShardPk: (keyword: string, shard: number) => `TOKEN#${keyword}#${shard}`,

  inventoryPk: (cityZone: string, skuId: string) => `STORE#${cityZone.toUpperCase()}#SKU#${skuId}`,
  inventorySk: (cycleCount: number, unitId: string) => `UNIT#${padCycle(cycleCount)}#${unitId}`,
  inventoryGsiPk: (status: string, cityZone: string) => `STATUS#${status}#${cityZone.toUpperCase()}`,
  inventoryGsiSk: (floorPriceInr: number, unitId: string) =>
    `${padPrice(floorPriceInr)}#${unitId}`,

  cbrFabricPk: (fabricType: string) => `FABRIC#${fabricType.toUpperCase()}`,
  cbrCaseSk: (proofScore: number, caseId: string) => `CASE#${padScore(proofScore)}#${caseId}`,

  graphNodePk: (type: string, id: string) => `NODE#${type.toUpperCase()}#${id.toUpperCase()}`,
  graphMetaSk: () => 'META',
  graphEdgeSk: (relation: string, targetType: string, targetId: string) =>
    `EDGE#${relation.toUpperCase()}#${targetType.toUpperCase()}#${targetId.toUpperCase()}`,
  graphTypeGsiPk: (type: string) => `TYPE#${type.toUpperCase()}`,

  zoneOrderPk: (cityZone: string, skuId: string) => `ZONE#${cityZone.toUpperCase()}#SKU#${skuId}`,
  zoneOrderSk: (orderId: string) => `AWAITING_DISPATCH#${orderId}`,
  zoneOrderUserGsiPk: (userSub: string) => `USER#${userSub}`,
  zoneOrderUserGsiSk: (updatedAtMs: number, orderId: string) =>
    `${padTimestamp(updatedAtMs)}#${orderId}`,

  hazardPk: (corridorId: string) => `CORRIDOR#${corridorId.toUpperCase()}`,
  hazardSk: (timestampMs: number, hazardId: string) => `${padTimestamp(timestampMs)}#${hazardId}`,

  wsConnectionPk: (connectionId: string) => `CONNECTION#${connectionId}`,
  wsCorridorGsiPk: (corridorId: string) => `CORRIDOR#${corridorId.toUpperCase()}`,
  wsUserGsiPk: (userSub: string) => `USER#${userSub}`,

  idempotencyPk: (scope: string, key: string) => `IDEMP#${scope}#${key}`,

  foodBatchPk: (batchId: string) => `BATCH#${batchId}`,
  foodBatchMetaSk: () => 'META',
  foodBatchStatusGsiPk: (status: string) => `STATUS#${status.toUpperCase()}`,
  foodBatchStatusGsiSk: (updatedAtMs: number, batchId: string) =>
    `${padTimestamp(updatedAtMs)}#${batchId}`,
} as const;
