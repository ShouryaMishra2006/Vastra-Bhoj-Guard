import { NotFoundError, UpgradePriceRuleError } from '../domain/errors';
import { Keys } from '../domain/keys';
import type { ActiveZoneOrder, DeliverySlot, GearInventoryUnit } from '../domain/types';
import {
  settleTripReturn,
  validateTradeInUpgrade,
  type CbrValuationResult,
  type ReturnSettlementResult,
} from '../engines/cbr-degradation';
import { TableNames, type DynamoItem, type IDynamoStore } from './dynamo-store';

function toInventoryUnit(raw: DynamoItem): GearInventoryUnit {
  return {
    unitId: String(raw.unitId),
    skuId: String(raw.skuId),
    title: String(raw.title),
    cityZone: String(raw.cityZone),
    fabricType: raw.fabricType as GearInventoryUnit['fabricType'],
    status: raw.status as GearInventoryUnit['status'],
    cycleCount: Number(raw.cycleCount),
    originalPriceInr: Number(raw.originalPriceInr),
    currentRentalPriceInr: Number(raw.currentRentalPriceInr),
    floorPriceCapInr: Number(raw.floorPriceCapInr),
    sanitizationFeeInr: Number(raw.sanitizationFeeInr),
    reservedByUserSub: raw.reservedByUserSub ? String(raw.reservedByUserSub) : undefined,
    currentOrderId: raw.currentOrderId ? String(raw.currentOrderId) : undefined,
    version: Number(raw.version),
    updatedAtMs: Number(raw.updatedAtMs),
  };
}

export class CircularEconomyRepository {
  constructor(private readonly store: IDynamoStore) {}

  async upsertInventoryUnit(unit: GearInventoryUnit): Promise<void> {
    await this.store.put(TableNames.gearInventoryUnits, {
      PK: Keys.inventoryPk(unit.cityZone, unit.skuId),
      SK: Keys.inventorySk(unit.cycleCount, unit.unitId),
      GSI1_PK: Keys.inventoryGsiPk(unit.status, unit.cityZone),
      GSI1_SK: Keys.inventoryGsiSk(unit.floorPriceCapInr, unit.unitId),
      ...unit,
    });
  }

  async listInventoryByZone(cityZone: string, status = 'AVAILABLE'): Promise<GearInventoryUnit[]> {
    const items = await this.store.query({
      tableName: TableNames.gearInventoryUnits,
      indexName: 'GSI1',
      pkValue: Keys.inventoryGsiPk(status, cityZone),
    });
    return items.map(toInventoryUnit);
  }

  async listInventoryForSku(cityZone: string, skuId: string): Promise<GearInventoryUnit[]> {
    const items = await this.store.query({
      tableName: TableNames.gearInventoryUnits,
      pkValue: Keys.inventoryPk(cityZone, skuId),
    });
    return items.map(toInventoryUnit);
  }

  /**
   * Reserves an inventory unit using OCC (ConditionExpression: version = :expected)
   * + idempotency lock and creates an ActiveZoneOrder awaiting dispatch.
   */
  async rentInventoryUnit(params: {
    readonly cityZone: string;
    readonly skuId: string;
    readonly unitId: string;
    readonly cycleCount: number;
    readonly expectedVersion: number;
    readonly userSub: string;
    readonly orderId: string;
    readonly deliverySlot: DeliverySlot;
    readonly idempotencyKey: string;
  }): Promise<{ readonly unit: GearInventoryUnit; readonly order: ActiveZoneOrder }> {
    const pk = Keys.inventoryPk(params.cityZone, params.skuId);
    const sk = Keys.inventorySk(params.cycleCount, params.unitId);
    const existingRaw = await this.store.get(TableNames.gearInventoryUnits, { PK: pk, SK: sk });
    if (!existingRaw) {
      throw new NotFoundError(`Inventory unit ${params.unitId} not found`);
    }
    const existing = toInventoryUnit(existingRaw);
    const nowMs = Date.now();
    const lockExpiresAt = Math.floor(nowMs / 1000) + 86400;

    const order: ActiveZoneOrder = {
      orderId: params.orderId,
      userSub: params.userSub,
      cityZone: params.cityZone.toUpperCase(),
      skuId: params.skuId,
      unitId: params.unitId,
      status: 'AWAITING_DISPATCH',
      paidAmountInr: existing.currentRentalPriceInr,
      sanitizationFeeInr: existing.sanitizationFeeInr,
      deliverySlot: params.deliverySlot,
      riderName: 'Vikram Negi (Zone Hub Partner)',
      riderPhone: '+91-98100-42108',
      milestones: [
        { label: 'Order Confirmed & Sanitized Gear Assigned', timestampMs: nowMs },
        { label: 'Awaiting Hub Dispatch / Corridor Sync', timestampMs: nowMs },
      ],
      version: 1,
      updatedAtMs: nowMs,
    };

    await this.store.transactWrite([
      {
        kind: 'Put',
        tableName: TableNames.idempotencyLocks,
        item: {
          PK: Keys.idempotencyPk('RENT_UNIT', params.idempotencyKey),
          SK: 'LOCK',
          expiresAt: lockExpiresAt,
        },
        condition: { mustNotExist: true, scopeForError: 'rentUnitIdempotency' },
      },
      {
        kind: 'Update',
        tableName: TableNames.gearInventoryUnits,
        key: { PK: pk, SK: sk },
        updates: {
          status: 'RESERVED',
          GSI1_PK: Keys.inventoryGsiPk('RESERVED', params.cityZone),
          reservedByUserSub: params.userSub,
          currentOrderId: params.orderId,
          updatedAtMs: nowMs,
        },
        expectedVersion: params.expectedVersion,
        entityName: `GearInventoryUnit(${params.unitId})`,
      },
      {
        kind: 'Put',
        tableName: TableNames.activeZoneOrders,
        item: {
          PK: Keys.zoneOrderPk(params.cityZone, params.skuId),
          SK: Keys.zoneOrderSk(params.orderId),
          GSI1_PK: Keys.zoneOrderUserGsiPk(params.userSub),
          GSI1_SK: Keys.zoneOrderUserGsiSk(nowMs, params.orderId),
          ...order,
        },
      },
    ]);

    return {
      unit: {
        ...existing,
        status: 'RESERVED',
        reservedByUserSub: params.userSub,
        currentOrderId: params.orderId,
        version: params.expectedVersion + 1,
        updatedAtMs: nowMs,
      },
      order,
    };
  }

  /**
   * Strict Trade-In & Upgrade Flow:
   * Enforces upgradedItemPrice >= degradedTradeInValue, reserves upgraded item with OCC,
   * and inserts traded-in unit into the local destination store pool at steep circular discount.
   */
  async executeTradeInUpgrade(params: {
    readonly userSub: string;
    readonly cityZone: string;
    readonly oldGearTitle: string;
    readonly oldGearSkuId: string;
    readonly oldGearFabricType: GearInventoryUnit['fabricType'];
    readonly oldGearOriginalPriceInr: number;
    readonly valuation: CbrValuationResult;
    readonly targetUnit: {
      readonly skuId: string;
      readonly unitId: string;
      readonly cycleCount: number;
      readonly expectedVersion: number;
    };
    readonly idempotencyKey: string;
  }): Promise<{
    readonly netPayableInr: number;
    readonly upgradedUnit: GearInventoryUnit;
    readonly pooledTradeInUnit: GearInventoryUnit;
  }> {
    const pk = Keys.inventoryPk(params.cityZone, params.targetUnit.skuId);
    const sk = Keys.inventorySk(params.targetUnit.cycleCount, params.targetUnit.unitId);
    const targetRaw = await this.store.get(TableNames.gearInventoryUnits, { PK: pk, SK: sk });
    if (!targetRaw) {
      throw new NotFoundError(`Target upgrade unit ${params.targetUnit.unitId} not found`);
    }
    const target = toInventoryUnit(targetRaw);

    const check = validateTradeInUpgrade(
      target.originalPriceInr,
      params.valuation.degradedTradeInValueInr,
    );
    if (!check.allowed) {
      throw new UpgradePriceRuleError(
        target.originalPriceInr,
        params.valuation.degradedTradeInValueInr,
      );
    }

    const nowMs = Date.now();
    const lockExpiresAt = Math.floor(nowMs / 1000) + 86400;
    const pooledUnitId = `TI-${nowMs}`;

    const pooledTradeInUnit: GearInventoryUnit = {
      unitId: pooledUnitId,
      skuId: params.oldGearSkuId,
      title: `${params.oldGearTitle} (Verified Trade-In Pool)`,
      cityZone: params.cityZone.toUpperCase(),
      fabricType: params.oldGearFabricType,
      status: 'AVAILABLE',
      cycleCount: 1,
      originalPriceInr: params.oldGearOriginalPriceInr,
      currentRentalPriceInr: params.valuation.cycleRentalPricesInr.cycle1,
      floorPriceCapInr: params.valuation.floorPriceCapInr,
      sanitizationFeeInr: 35,
      version: 1,
      updatedAtMs: nowMs,
    };

    await this.store.transactWrite([
      {
        kind: 'Put',
        tableName: TableNames.idempotencyLocks,
        item: {
          PK: Keys.idempotencyPk('TRADE_IN_UPGRADE', params.idempotencyKey),
          SK: 'LOCK',
          expiresAt: lockExpiresAt,
        },
        condition: { mustNotExist: true, scopeForError: 'tradeInUpgradeIdempotency' },
      },
      {
        kind: 'Update',
        tableName: TableNames.gearInventoryUnits,
        key: { PK: pk, SK: sk },
        updates: {
          status: 'RESERVED',
          GSI1_PK: Keys.inventoryGsiPk('RESERVED', params.cityZone),
          reservedByUserSub: params.userSub,
          updatedAtMs: nowMs,
        },
        expectedVersion: params.targetUnit.expectedVersion,
        entityName: `GearInventoryUnit(${target.unitId})`,
      },
      {
        kind: 'Put',
        tableName: TableNames.gearInventoryUnits,
        item: {
          PK: Keys.inventoryPk(pooledTradeInUnit.cityZone, pooledTradeInUnit.skuId),
          SK: Keys.inventorySk(pooledTradeInUnit.cycleCount, pooledTradeInUnit.unitId),
          GSI1_PK: Keys.inventoryGsiPk(pooledTradeInUnit.status, pooledTradeInUnit.cityZone),
          GSI1_SK: Keys.inventoryGsiSk(pooledTradeInUnit.floorPriceCapInr, pooledTradeInUnit.unitId),
          ...pooledTradeInUnit,
        },
      },
    ]);

    return {
      netPayableInr: check.netPayableInr,
      upgradedUnit: {
        ...target,
        status: 'RESERVED',
        reservedByUserSub: params.userSub,
        version: params.targetUnit.expectedVersion + 1,
        updatedAtMs: nowMs,
      },
      pooledTradeInUnit,
    };
  }

  /**
   * Post-trip rental return: deducts ₹30-₹40 sanitization fee, refunds remainder,
   * increments cycleCount, steps down price tier floored at floorPriceCapInr, and uses OCC.
   */
  async completeTripReturn(params: {
    readonly cityZone: string;
    readonly skuId: string;
    readonly unitId: string;
    readonly currentCycleCount: number;
    readonly expectedUnitVersion: number;
    readonly orderId: string;
    readonly expectedOrderVersion: number;
    readonly category: 'OUTERWEAR' | 'MID_LAYER' | 'FOOTWEAR' | 'ACCESSORY' | 'NUTRITION';
    readonly idempotencyKey: string;
  }): Promise<{ readonly settlement: ReturnSettlementResult; readonly updatedUnit: GearInventoryUnit }> {
    const unitPk = Keys.inventoryPk(params.cityZone, params.skuId);
    const oldSk = Keys.inventorySk(params.currentCycleCount, params.unitId);
    const unitRaw = await this.store.get(TableNames.gearInventoryUnits, { PK: unitPk, SK: oldSk });
    if (!unitRaw) {
      throw new NotFoundError(`Inventory unit ${params.unitId} not found`);
    }
    const unit = toInventoryUnit(unitRaw);

    const orderPk = Keys.zoneOrderPk(params.cityZone, params.skuId);
    const orderSk = Keys.zoneOrderSk(params.orderId);
    const orderRaw = await this.store.get(TableNames.activeZoneOrders, { PK: orderPk, SK: orderSk });
    if (!orderRaw) {
      throw new NotFoundError(`Order ${params.orderId} not found`);
    }

    const settlement = settleTripReturn({
      paidAmountInr: Number(orderRaw.paidAmountInr),
      category: params.category,
      currentCycleCount: unit.cycleCount,
      currentRentalPriceInr: unit.currentRentalPriceInr,
      floorPriceCapInr: unit.floorPriceCapInr,
      customSanitizationFeeInr: unit.sanitizationFeeInr,
    });

    const nowMs = Date.now();
    const lockExpiresAt = Math.floor(nowMs / 1000) + 86400;
    const nextUnit: GearInventoryUnit = {
      ...unit,
      status: 'AVAILABLE',
      cycleCount: settlement.nextCycleCount,
      currentRentalPriceInr: settlement.nextCycleRentalPriceInr,
      reservedByUserSub: undefined,
      currentOrderId: undefined,
      version: params.expectedUnitVersion + 1,
      updatedAtMs: nowMs,
    };

    const existingMilestones = (orderRaw.milestones as Array<{ label: string; timestampMs: number }>) ?? [];

    await this.store.transactWrite([
      {
        kind: 'Put',
        tableName: TableNames.idempotencyLocks,
        item: {
          PK: Keys.idempotencyPk('RETURN_UNIT', params.idempotencyKey),
          SK: 'LOCK',
          expiresAt: lockExpiresAt,
        },
        condition: { mustNotExist: true, scopeForError: 'returnUnitIdempotency' },
      },
      {
        kind: 'Delete',
        tableName: TableNames.gearInventoryUnits,
        key: { PK: unitPk, SK: oldSk },
        expectedVersion: params.expectedUnitVersion,
        entityName: `GearInventoryUnit(${params.unitId})`,
      },
      {
        kind: 'Put',
        tableName: TableNames.gearInventoryUnits,
        item: {
          PK: unitPk,
          SK: Keys.inventorySk(nextUnit.cycleCount, nextUnit.unitId),
          GSI1_PK: Keys.inventoryGsiPk('AVAILABLE', params.cityZone),
          GSI1_SK: Keys.inventoryGsiSk(nextUnit.floorPriceCapInr, nextUnit.unitId),
          ...nextUnit,
        },
      },
      {
        kind: 'Update',
        tableName: TableNames.activeZoneOrders,
        key: { PK: orderPk, SK: orderSk },
        updates: {
          status: 'RETURNED_COMPLETED',
          milestones: [
            ...existingMilestones,
            {
              label: `Returned & Sanitized (₹${settlement.refundAmountInr} refunded, Cycle ${settlement.nextCycleCount})`,
              timestampMs: nowMs,
            },
          ],
          updatedAtMs: nowMs,
        },
        expectedVersion: params.expectedOrderVersion,
        entityName: `ActiveZoneOrder(${params.orderId})`,
      },
    ]);

    return { settlement, updatedUnit: nextUnit };
  }
}
