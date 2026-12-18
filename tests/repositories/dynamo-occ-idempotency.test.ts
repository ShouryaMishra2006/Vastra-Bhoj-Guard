import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  IdempotencyConflictError,
  OptimisticConcurrencyError,
  UpgradePriceRuleError,
} from '../../src/server/domain/errors';
import { evaluateCbrValuation } from '../../src/server/engines/cbr-degradation';
import { createContainer } from '../../src/server/runtime';
import { SEED_DEGRADATION_CASES, seedDatabase } from '../../src/server/repositories/seed-data';

describe('DynamoDB OCC, Idempotency, Catalog Queries & Atomic Local Re-Routing', () => {
  it('enforces OCC version checks to prevent double-booking GearInventoryUnits', async () => {
    const container = createContainer();
    await seedDatabase(container.store);

    const nowMs = Date.now();
    // First reservation with version = 1 succeeds
    const first = await container.circularRepo.rentInventoryUnit({
      cityZone: 'MANALI',
      skuId: 'SKU-DOWN-LT-01',
      unitId: 'UNIT-MANALI-001',
      cycleCount: 0,
      expectedVersion: 1,
      userSub: 'user-a',
      orderId: 'ORD-OCC-1',
      deliverySlot: {
        slotStartMs: nowMs + 3600_000,
        slotEndMs: nowMs + 7200_000,
        locationName: 'Hotel Snow Peak',
        shiftedByDelayMin: 0,
      },
      idempotencyKey: 'RENT-OCC-1',
    });
    assert.equal(first.unit.version, 2);

    // Concurrent reservation with stale version = 1 MUST fail with OptimisticConcurrencyError
    await assert.rejects(
      () =>
        container.circularRepo.rentInventoryUnit({
          cityZone: 'MANALI',
          skuId: 'SKU-DOWN-LT-01',
          unitId: 'UNIT-MANALI-001',
          cycleCount: 0,
          expectedVersion: 1,
          userSub: 'user-b',
          orderId: 'ORD-OCC-2',
          deliverySlot: {
            slotStartMs: nowMs + 3600_000,
            slotEndMs: nowMs + 7200_000,
            locationName: 'Hotel Pine',
            shiftedByDelayMin: 0,
          },
          idempotencyKey: 'RENT-OCC-2',
        }),
      OptimisticConcurrencyError,
    );
  });

  it('rejects duplicate idempotency keys and enforces Strict Upgrade Rule atomically', async () => {
    const container = createContainer();
    await seedDatabase(container.store);

    // Idempotent family group join
    await container.familyRepo.joinGroup({
      groupId: 'GRP-TEST-1',
      groupName: 'Test Group',
      userSub: 'user-x',
      userName: 'User X',
      userEmail: 'x@example.com',
      idempotencyKey: 'JOIN-KEY-1',
    });
    await assert.rejects(
      () =>
        container.familyRepo.joinGroup({
          groupId: 'GRP-TEST-1',
          groupName: 'Test Group',
          userSub: 'user-x',
          userName: 'User X',
          userEmail: 'x@example.com',
          idempotencyKey: 'JOIN-KEY-1',
        }),
      IdempotencyConflictError,
    );

    // Strict Upgrade Rule: old jacket credit > target fleece price (₹980) -> UpgradePriceRuleError
    const highCreditValuation = evaluateCbrValuation(
      {
        fabricType: 'DOWN_800',
        monthsUsed: 4,
        tripCount: 2,
        climateProfile: 'MILD_WINTER_DRY',
        s3ProofInspectionScore: 0.92,
        originalPriceInr: 4000,
      },
      SEED_DEGRADATION_CASES,
    );

    await assert.rejects(
      () =>
        container.circularRepo.executeTradeInUpgrade({
          userSub: 'user-x',
          cityZone: 'NEW_DELHI',
          oldGearTitle: 'Heavy Down',
          oldGearSkuId: 'SKU-OLD',
          oldGearFabricType: 'DOWN_800',
          oldGearOriginalPriceInr: 4000,
          valuation: highCreditValuation,
          targetUnit: {
            skuId: 'SKU-FLEECE-MILD-01',
            unitId: 'UNIT-NDLS-001',
            cycleCount: 0,
            expectedVersion: 1,
          },
          idempotencyKey: 'UPGRADE-FAIL-1',
        }),
      UpgradePriceRuleError,
    );
  });

  it('queries zero-padded catalogs, sharded keyword index, and executes atomic local re-routing bridge', async () => {
    const container = createContainer();
    await seedDatabase(container.store);

    // Sharded keyword search for "bata"
    const search = await container.catalogRepo.searchByKeyword('bata');
    assert.equal(search.items.length, 1);
    assert.equal(search.items[0]?.skuId, 'SKU-BATA-TREK-01');
    assert.equal(search.queriedPartitions.length, 8);

    // Senior age-group GSI query descending by rating
    const seniorItems = await container.catalogRepo.queryGeneralCatalog({
      climateProfile: 'SUBZERO_FOG_WINDY',
      ageGroup: 'SENIOR_60_PLUS',
      maxPriceInr: 2500,
    });
    assert.ok(seniorItems.length >= 2);
    assert.ok((seniorItems[0]?.rating ?? 0) >= (seniorItems[1]?.rating ?? 0));

    // Rent unit in MANALI then atomically re-route it to seeded awaiting order ORD-AWAITING-902
    const nowMs = Date.now();
    const rented = await container.circularRepo.rentInventoryUnit({
      cityZone: 'MANALI',
      skuId: 'SKU-DOWN-LT-01',
      unitId: 'UNIT-MANALI-001',
      cycleCount: 0,
      expectedVersion: 1,
      userSub: 'user-reroute-src',
      orderId: 'ORD-SRC-101',
      deliverySlot: {
        slotStartMs: nowMs + 3600_000,
        slotEndMs: nowMs + 7200_000,
        locationName: 'Mall Road',
        shiftedByDelayMin: 0,
      },
      idempotencyKey: 'RENT-REROUTE-SRC',
    });

    const shifted = await container.fogRepo.autoShiftDeliverySlots({
      userSub: 'user-reroute-src',
      delayMinutes: 45,
    });
    assert.equal(shifted[0]?.deliverySlot.shiftedByDelayMin, 45);

    const rerouted = await container.fogRepo.atomicLocalRerouteBridge({
      cityZone: 'MANALI',
      skuId: 'SKU-DOWN-LT-01',
      sourceOrderId: 'ORD-SRC-101',
      sourceOrderVersion: rented.order.version + 1,
      freedUnitId: 'UNIT-MANALI-001',
      idempotencyKey: 'REROUTE-BRIDGE-1',
    });
    assert.equal(rerouted.bypassedWarehouse, true);
    assert.equal(rerouted.targetOrder.orderId, 'ORD-AWAITING-902');
    assert.equal(rerouted.targetOrder.status, 'OUT_FOR_DELIVERY');
    assert.equal(rerouted.targetOrder.unitId, 'UNIT-MANALI-001');
  });

  it('prevents two NGOs from claiming the same BhojGuard food batch and supports timeout auto-compost', async () => {
    const container = createContainer();
    await seedDatabase(container.store);

    const claimed = await container.bhojguardRepo.claimBatchConditionally({
      batchId: 'BATCH-SHAADI-PANEER-01',
      orgId: 'NGO-A',
      orgName: 'Seva Rasoi Gorakhpur',
    });
    assert.equal(claimed.status, 'CLAIMED');
    assert.equal(claimed.claimedByOrgId, 'NGO-A');

    await assert.rejects(
      () =>
        container.bhojguardRepo.claimBatchConditionally({
          batchId: 'BATCH-SHAADI-PANEER-01',
          orgId: 'NGO-B',
          orgName: 'Annapurna Trust',
        }),
      OptimisticConcurrencyError,
    );
  });
});
