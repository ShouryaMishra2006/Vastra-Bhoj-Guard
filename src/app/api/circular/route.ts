import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getServerSession } from '@/server/auth/session';
import { DomainError } from '@/server/domain/errors';
import {
  buildRetainedCase,
  evaluateCbrValuation,
  validateTradeInUpgrade,
} from '@/server/engines/cbr-degradation';
import { inspectGarmentPhoto } from '@/server/engines/vision-inspection';
import { createProofPhotoUploadUrl } from '@/server/repositories/aws-clients';
import { getServerContainer } from '@/server/runtime';

const CircularActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('PRESIGN_PROOF'),
    filename: z.string().min(3),
    contentType: z.string().default('image/jpeg'),
  }),
  z.object({
    action: z.literal('INSPECT_PHOTO'),
    filename: z.string().optional(),
    imageBase64: z.string().optional(),
    mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
    checklist: z
      .object({
        garmentVerified: z.boolean().optional(),
        seamOrFabricTear: z.boolean().optional(),
        stainOrDiscoloration: z.boolean().optional(),
        pillingOrLoftFlattening: z.boolean().optional(),
        zipperOrClosureDamage: z.boolean().optional(),
      })
      .optional(),
  }),
  z.object({
    action: z.literal('EVALUATE_CBR'),
    fabricType: z.enum(['DOWN_800', 'SYNTHETIC_PRIMALOFT', 'WOOL_MERINO', 'HARDSHELL_GORE', 'THERMAL_FLEECE']),
    monthsUsed: z.number().min(0).max(120),
    tripCount: z.number().min(0).max(100).default(4),
    climateProfile: z.enum(['SUBZERO_FOG_WINDY', 'MILD_WINTER_DRY', 'RAIN_CHILL']).default('SUBZERO_FOG_WINDY'),
    s3ProofInspectionScore: z.number().min(0).max(1),
    originalPriceInr: z.number().min(200).max(100000),
    currentCycleCount: z.number().int().min(0).default(0),
  }),
  z.object({
    action: z.literal('EXECUTE_TRADE_IN_UPGRADE'),
    cityZone: z.string().default('MANALI'),
    oldGearTitle: z.string().min(2),
    oldGearSkuId: z.string().default('SKU-OLD-USER-GEAR'),
    oldGearFabricType: z.enum(['DOWN_800', 'SYNTHETIC_PRIMALOFT', 'WOOL_MERINO', 'HARDSHELL_GORE', 'THERMAL_FLEECE']),
    monthsUsed: z.number().min(0).max(120),
    tripCount: z.number().min(0).max(100).default(4),
    climateProfile: z.enum(['SUBZERO_FOG_WINDY', 'MILD_WINTER_DRY', 'RAIN_CHILL']).default('SUBZERO_FOG_WINDY'),
    s3ProofInspectionScore: z.number().min(0).max(1),
    oldGearOriginalPriceInr: z.number().min(200),
    targetSkuId: z.string().min(2),
    targetUnitId: z.string().min(2),
    targetCycleCount: z.number().int().min(0),
    targetExpectedVersion: z.number().int().min(1),
    idempotencyKey: z.string().optional(),
  }),
  z.object({
    action: z.literal('RENT_UNIT'),
    cityZone: z.string().default('MANALI'),
    skuId: z.string().min(2),
    unitId: z.string().min(2),
    cycleCount: z.number().int().min(0),
    expectedVersion: z.number().int().min(1),
    locationName: z.string().default('Mall Road Partner Hotel'),
    idempotencyKey: z.string().optional(),
  }),
  z.object({
    action: z.literal('COMPLETE_RETURN'),
    cityZone: z.string().default('MANALI'),
    skuId: z.string().min(2),
    unitId: z.string().min(2),
    currentCycleCount: z.number().int().min(0),
    expectedUnitVersion: z.number().int().min(1),
    orderId: z.string().min(2),
    expectedOrderVersion: z.number().int().min(1),
    category: z.enum(['OUTERWEAR', 'MID_LAYER', 'FOOTWEAR', 'ACCESSORY', 'NUTRITION']).default('OUTERWEAR'),
    retainInspectionScore: z.number().min(0).max(1).default(0.82),
    idempotencyKey: z.string().optional(),
  }),
]);

export async function GET(req: Request) {
  const session = (await getServerSession()) ?? {
    userSub: 'demo-traveler-sub',
    email: 'aarav@fogshield.in',
    name: 'Aarav Verma',
  };
  const { searchParams } = new URL(req.url);
  const cityZone = (searchParams.get('cityZone') || 'MANALI').toUpperCase();
  const container = await getServerContainer();

  const [availableUnits, userOrders] = await Promise.all([
    container.circularRepo.listInventoryByZone(cityZone, 'AVAILABLE'),
    container.fogRepo.listOrdersForUser(session.userSub),
  ]);

  return NextResponse.json({ cityZone, availableUnits, userOrders });
}

export async function POST(req: Request) {
  try {
    const session = (await getServerSession()) ?? {
      userSub: 'demo-traveler-sub',
      email: 'aarav@fogshield.in',
      name: 'Aarav Verma',
    };
    const parsed = CircularActionSchema.parse(await req.json());
    const container = await getServerContainer();

    if (parsed.action === 'PRESIGN_PROOF') {
      const presigned = await createProofPhotoUploadUrl({
        userSub: session.userSub,
        filename: parsed.filename,
        contentType: parsed.contentType,
      });
      return NextResponse.json({ ok: true, ...presigned });
    }

    if (parsed.action === 'INSPECT_PHOTO') {
      const inspection = await inspectGarmentPhoto({
        imageBase64: parsed.imageBase64,
        mediaType: parsed.mediaType,
        fileName: parsed.filename,
        fallbackChecklist: parsed.checklist,
      });
      return NextResponse.json({ ok: true, inspection });
    }

    if (parsed.action === 'EVALUATE_CBR') {
      const cases = await container.cbrGraphRepo.listCasesByFabric(parsed.fabricType);
      const valuation = evaluateCbrValuation(
        {
          fabricType: parsed.fabricType,
          monthsUsed: parsed.monthsUsed,
          tripCount: parsed.tripCount,
          climateProfile: parsed.climateProfile,
          s3ProofInspectionScore: parsed.s3ProofInspectionScore,
          originalPriceInr: parsed.originalPriceInr,
          currentCycleCount: parsed.currentCycleCount,
        },
        cases,
      );
      const available = await container.circularRepo.listInventoryByZone('MANALI', 'AVAILABLE');
      const upgradeOptions = available.map((u) => ({
        unit: u,
        upgradeCheck: validateTradeInUpgrade(u.originalPriceInr, valuation.degradedTradeInValueInr),
      }));
      return NextResponse.json({ ok: true, valuation, upgradeOptions });
    }

    if (parsed.action === 'EXECUTE_TRADE_IN_UPGRADE') {
      const cases = await container.cbrGraphRepo.listCasesByFabric(parsed.oldGearFabricType);
      const valuation = evaluateCbrValuation(
        {
          fabricType: parsed.oldGearFabricType,
          monthsUsed: parsed.monthsUsed,
          tripCount: parsed.tripCount,
          climateProfile: parsed.climateProfile,
          s3ProofInspectionScore: parsed.s3ProofInspectionScore,
          originalPriceInr: parsed.oldGearOriginalPriceInr,
        },
        cases,
      );

      const res = await container.circularRepo.executeTradeInUpgrade({
        userSub: session.userSub,
        cityZone: parsed.cityZone,
        oldGearTitle: parsed.oldGearTitle,
        oldGearSkuId: parsed.oldGearSkuId,
        oldGearFabricType: parsed.oldGearFabricType,
        oldGearOriginalPriceInr: parsed.oldGearOriginalPriceInr,
        valuation,
        targetUnit: {
          skuId: parsed.targetSkuId,
          unitId: parsed.targetUnitId,
          cycleCount: parsed.targetCycleCount,
          expectedVersion: parsed.targetExpectedVersion,
        },
        idempotencyKey:
          parsed.idempotencyKey ?? `${session.userSub}:UPGRADE:${parsed.targetUnitId}:${Date.now()}`,
      });
      return NextResponse.json({ ok: true, valuation, ...res }, { status: 201 });
    }

    if (parsed.action === 'RENT_UNIT') {
      const nowMs = Date.now();
      const orderId = `ORD-${nowMs.toString(36).toUpperCase()}`;
      const res = await container.circularRepo.rentInventoryUnit({
        cityZone: parsed.cityZone,
        skuId: parsed.skuId,
        unitId: parsed.unitId,
        cycleCount: parsed.cycleCount,
        expectedVersion: parsed.expectedVersion,
        userSub: session.userSub,
        orderId,
        deliverySlot: {
          slotStartMs: nowMs + 7200_000,
          slotEndMs: nowMs + 10800_000,
          locationName: parsed.locationName,
          shiftedByDelayMin: 0,
        },
        idempotencyKey: parsed.idempotencyKey ?? `${session.userSub}:RENT:${parsed.unitId}:${nowMs}`,
      });
      return NextResponse.json({ ok: true, ...res }, { status: 201 });
    }

    // COMPLETE_RETURN + Retain CBR case back into library
    const result = await container.circularRepo.completeTripReturn({
      cityZone: parsed.cityZone,
      skuId: parsed.skuId,
      unitId: parsed.unitId,
      currentCycleCount: parsed.currentCycleCount,
      expectedUnitVersion: parsed.expectedUnitVersion,
      orderId: parsed.orderId,
      expectedOrderVersion: parsed.expectedOrderVersion,
      category: parsed.category,
      idempotencyKey: parsed.idempotencyKey ?? `${session.userSub}:RET:${parsed.orderId}`,
    });

    const retainedCase = buildRetainedCase({
      inspectionId: parsed.orderId,
      fabricType: result.updatedUnit.fabricType,
      monthsUsed: Math.max(1, result.updatedUnit.cycleCount * 3),
      tripCount: Math.max(1, result.updatedUnit.cycleCount),
      climateProfile: 'SUBZERO_FOG_WINDY',
      s3ProofInspectionScore: parsed.retainInspectionScore,
      observedDegradationRatio: 1 - parsed.retainInspectionScore * 0.85,
      nowMs: Date.now(),
    });
    await container.cbrGraphRepo.retainCase(retainedCase, `RETAIN-${parsed.orderId}`);

    return NextResponse.json({ ok: true, ...result, retainedCase });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }
    const message = err instanceof Error ? err.message : 'Circular economy error';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
