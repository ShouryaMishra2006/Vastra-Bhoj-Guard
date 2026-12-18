import { NotFoundError } from '../domain/errors';
import { Keys } from '../domain/keys';
import type { ActiveZoneOrder, CorridorHazard } from '../domain/types';
import { TableNames, type DynamoItem, type IDynamoStore } from './dynamo-store';

function toActiveOrder(raw: DynamoItem): ActiveZoneOrder {
  return {
    orderId: String(raw.orderId),
    userSub: String(raw.userSub),
    cityZone: String(raw.cityZone),
    skuId: String(raw.skuId),
    unitId: String(raw.unitId),
    status: raw.status as ActiveZoneOrder['status'],
    paidAmountInr: Number(raw.paidAmountInr),
    sanitizationFeeInr: Number(raw.sanitizationFeeInr),
    deliverySlot: raw.deliverySlot as ActiveZoneOrder['deliverySlot'],
    pickupSlot: raw.pickupSlot as ActiveZoneOrder['pickupSlot'],
    riderName: String(raw.riderName),
    riderPhone: String(raw.riderPhone),
    milestones: (raw.milestones as ActiveZoneOrder['milestones']) ?? [],
    version: Number(raw.version),
    updatedAtMs: Number(raw.updatedAtMs),
  };
}

export class FogLogisticsRepository {
  constructor(private readonly store: IDynamoStore) {}

  async reportHazard(
    hazard: CorridorHazard,
    idempotencyKey: string,
  ): Promise<CorridorHazard> {
    const lockExpiresAt = Math.floor(Date.now() / 1000) + 86400;
    await this.store.transactWrite([
      {
        kind: 'Put',
        tableName: TableNames.idempotencyLocks,
        item: {
          PK: Keys.idempotencyPk('REPORT_HAZARD', idempotencyKey),
          SK: 'LOCK',
          expiresAt: lockExpiresAt,
        },
        condition: { mustNotExist: true, scopeForError: 'reportHazardIdempotency' },
      },
      {
        kind: 'Put',
        tableName: TableNames.corridorHazards,
        item: {
          PK: Keys.hazardPk(hazard.corridorId),
          SK: Keys.hazardSk(hazard.reportedAtMs, hazard.hazardId),
          ...hazard,
        },
      },
    ]);
    return hazard;
  }

  async listActiveHazards(corridorId: string): Promise<CorridorHazard[]> {
    const items = await this.store.query({
      tableName: TableNames.corridorHazards,
      pkValue: Keys.hazardPk(corridorId),
      scanIndexForward: false,
      limit: 25,
    });
    return items.map((h) => ({
      hazardId: String(h.hazardId),
      corridorId: String(h.corridorId),
      hazardType: h.hazardType as CorridorHazard['hazardType'],
      severity: h.severity as CorridorHazard['severity'],
      description: String(h.description),
      penaltyMin: Number(h.penaltyMin),
      visibilityMeters: h.visibilityMeters !== undefined ? Number(h.visibilityMeters) : undefined,
      reportedByUserSub: String(h.reportedByUserSub),
      reportedAtMs: Number(h.reportedAtMs),
      expiresAt: Number(h.expiresAt),
    }));
  }

  async listOrdersForUser(userSub: string): Promise<ActiveZoneOrder[]> {
    const items = await this.store.query({
      tableName: TableNames.activeZoneOrders,
      indexName: 'GSI1',
      pkValue: Keys.zoneOrderUserGsiPk(userSub),
      scanIndexForward: false,
    });
    return items.map(toActiveOrder);
  }

  async listAwaitingOrdersInZoneSku(cityZone: string, skuId: string): Promise<ActiveZoneOrder[]> {
    const items = await this.store.query({
      tableName: TableNames.activeZoneOrders,
      pkValue: Keys.zoneOrderPk(cityZone, skuId),
      skBeginsWith: 'AWAITING_DISPATCH#',
    });
    return items.map(toActiveOrder);
  }

  /**
   * Fog-Synced Auto-Shifting Delivery & Pickup Slots:
   * Shifts hotel delivery and departure pickup windows forward when fog delays the traveler.
   */
  async autoShiftDeliverySlots(params: {
    readonly userSub: string;
    readonly delayMinutes: number;
  }): Promise<ActiveZoneOrder[]> {
    const orders = await this.listOrdersForUser(params.userSub);
    const updatedOrders: ActiveZoneOrder[] = [];
    const shiftMs = Math.max(0, params.delayMinutes) * 60_000;
    const nowMs = Date.now();

    for (const order of orders) {
      if (order.status === 'RETURNED_COMPLETED' || order.status === 'CANCELLED') {
        continue;
      }
      const nextDelivery = {
        ...order.deliverySlot,
        slotStartMs: order.deliverySlot.slotStartMs + shiftMs,
        slotEndMs: order.deliverySlot.slotEndMs + shiftMs,
        shiftedByDelayMin: order.deliverySlot.shiftedByDelayMin + params.delayMinutes,
      };
      const nextPickup = order.pickupSlot
        ? {
            ...order.pickupSlot,
            slotStartMs: order.pickupSlot.slotStartMs + shiftMs,
            slotEndMs: order.pickupSlot.slotEndMs + shiftMs,
            shiftedByDelayMin: order.pickupSlot.shiftedByDelayMin + params.delayMinutes,
          }
        : undefined;

      const updatedRaw = await this.store.updateWithVersion(
        TableNames.activeZoneOrders,
        {
          PK: Keys.zoneOrderPk(order.cityZone, order.skuId),
          SK: Keys.zoneOrderSk(order.orderId),
        },
        {
          deliverySlot: nextDelivery,
          pickupSlot: nextPickup,
          milestones: [
            ...order.milestones,
            {
              label: `Fog-Synced Auto-Shift: Delivery slot shifted +${params.delayMinutes} min to match delayed arrival`,
              timestampMs: nowMs,
            },
          ],
          updatedAtMs: nowMs,
        },
        order.version,
        `ActiveZoneOrder(${order.orderId})`,
      );
      updatedOrders.push(toActiveOrder(updatedRaw));
    }

    return updatedOrders;
  }

  /**
   * Atomic Local Return-to-Order Re-Routing Bridge:
   * When a traveler in ZONE#<cityZone> cancels/returns/upgrades an item, queries ActiveZoneOrders
   * and atomically re-routes the delivery partner directly to the awaiting order without a warehouse return.
   */
  async atomicLocalRerouteBridge(params: {
    readonly cityZone: string;
    readonly skuId: string;
    readonly sourceOrderId: string;
    readonly sourceOrderVersion: number;
    readonly freedUnitId: string;
    readonly idempotencyKey: string;
  }): Promise<{
    readonly sourceOrderId: string;
    readonly targetOrder: ActiveZoneOrder;
    readonly bypassedWarehouse: true;
  }> {
    const awaiting = await this.listAwaitingOrdersInZoneSku(params.cityZone, params.skuId);
    const target = awaiting.find(
      (o) => o.orderId !== params.sourceOrderId && o.status === 'AWAITING_DISPATCH',
    );
    if (!target) {
      throw new NotFoundError(
        `No awaiting dispatch order found in ZONE#${params.cityZone}#SKU#${params.skuId} for local re-routing.`,
      );
    }

    const sourcePk = Keys.zoneOrderPk(params.cityZone, params.skuId);
    const sourceSk = Keys.zoneOrderSk(params.sourceOrderId);
    const sourceRaw = await this.store.get(TableNames.activeZoneOrders, { PK: sourcePk, SK: sourceSk });
    if (!sourceRaw) {
      throw new NotFoundError(`Source order ${params.sourceOrderId} not found`);
    }
    const sourceOrder = toActiveOrder(sourceRaw);

    const nowMs = Date.now();
    const lockExpiresAt = Math.floor(nowMs / 1000) + 86400;

    await this.store.transactWrite([
      {
        kind: 'Put',
        tableName: TableNames.idempotencyLocks,
        item: {
          PK: Keys.idempotencyPk('LOCAL_REROUTE', params.idempotencyKey),
          SK: 'LOCK',
          expiresAt: lockExpiresAt,
        },
        condition: { mustNotExist: true, scopeForError: 'localRerouteIdempotency' },
      },
      {
        kind: 'Update',
        tableName: TableNames.activeZoneOrders,
        key: { PK: sourcePk, SK: sourceSk },
        updates: {
          status: 'REROUTED_LOCALLY',
          milestones: [
            ...sourceOrder.milestones,
            {
              label: `Unit ${params.freedUnitId} re-routed directly to order ${target.orderId} in ${params.cityZone} (warehouse bypassed)`,
              timestampMs: nowMs,
            },
          ],
          updatedAtMs: nowMs,
        },
        expectedVersion: params.sourceOrderVersion,
        entityName: `ActiveZoneOrder(${params.sourceOrderId})`,
      },
      {
        kind: 'Update',
        tableName: TableNames.activeZoneOrders,
        key: {
          PK: Keys.zoneOrderPk(target.cityZone, target.skuId),
          SK: Keys.zoneOrderSk(target.orderId),
        },
        updates: {
          status: 'OUT_FOR_DELIVERY',
          unitId: params.freedUnitId,
          riderName: sourceOrder.riderName,
          riderPhone: sourceOrder.riderPhone,
          milestones: [
            ...target.milestones,
            {
              label: `Express Local Bridge: Rider ${sourceOrder.riderName} re-routed directly with sanitized unit ${params.freedUnitId}`,
              timestampMs: nowMs,
            },
          ],
          updatedAtMs: nowMs,
        },
        expectedVersion: target.version,
        entityName: `ActiveZoneOrder(${target.orderId})`,
      },
    ]);

    return {
      sourceOrderId: params.sourceOrderId,
      targetOrder: {
        ...target,
        status: 'OUT_FOR_DELIVERY',
        unitId: params.freedUnitId,
        riderName: sourceOrder.riderName,
        riderPhone: sourceOrder.riderPhone,
        version: target.version + 1,
        updatedAtMs: nowMs,
      },
      bypassedWarehouse: true,
    };
  }
}
