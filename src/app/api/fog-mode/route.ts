import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getServerSession } from '@/server/auth/session';
import { resolveFogWsUrl } from '@/server/config/deployed-runtime';
import { DomainError } from '@/server/domain/errors';
import { fetchLiveCorridorVisibility } from '@/server/live/open-meteo';
import { publishSqsMessage } from '@/server/repositories/aws-clients';
import { getServerContainer } from '@/server/runtime';

const FogActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('REPORT_HAZARD'),
    corridorId: z.string().default('GKP-NDLS-NH27'),
    hazardType: z.enum([
      'DENSE_FOG_BLACKSPOT',
      'PILE_UP',
      'BLACK_ICE',
      'STALLED_TRAIN',
      'STAMPEDE_RISK',
    ]),
    description: z.string().min(4).max(300),
    visibilityMeters: z.number().min(2).max(2000).optional(),
    triggerSosFamilyAlert: z.boolean().default(true),
    idempotencyKey: z.string().optional(),
  }),
  z.object({
    action: z.literal('SHIFT_DELIVERY_SLOTS'),
    delayMinutes: z.number().int().min(10).max(720),
  }),
  z.object({
    action: z.literal('ATOMIC_LOCAL_REROUTE'),
    cityZone: z.string().default('MANALI'),
    skuId: z.string().default('SKU-DOWN-LT-01'),
    sourceOrderId: z.string().min(3),
    sourceOrderVersion: z.number().int().min(1),
    freedUnitId: z.string().min(3),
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
  const corridorId = (searchParams.get('corridorId') || 'GKP-NDLS-NH27').toUpperCase();
  const cityZone = (searchParams.get('cityZone') || 'MANALI').toUpperCase();
  const skuId = searchParams.get('skuId') || 'SKU-DOWN-LT-01';

  const container = await getServerContainer();
  const [hazards, userOrders, awaitingZoneOrders, liveCorridor] = await Promise.all([
    container.fogRepo.listActiveHazards(corridorId),
    container.fogRepo.listOrdersForUser(session.userSub),
    container.fogRepo.listAwaitingOrdersInZoneSku(cityZone, skuId),
    fetchLiveCorridorVisibility(corridorId),
  ]);

  const denseFogActive = liveCorridor.fogAlertActive || hazards.some((h) => h.hazardType === 'DENSE_FOG_BLACKSPOT');
  const junctionAlert = denseFogActive
    ? {
        junction: liveCorridor.corridorName,
        visibilityMeters: liveCorridor.visibilityMeters,
        riskLevel: 'HIGH',
        advisory:
          'Dense winter fog (< 50m visibility) reported along this highway corridor. Auto-shift your hotel delivery and pickup slots by 45 minutes and keep hazard lights on.',
      }
    : null;

  return NextResponse.json({
    corridorId,
    liveCorridor,
    hazards,
    junctionAlert,
    userOrders,
    awaitingZoneOrders,
    dataSource: liveCorridor.dataSource,
    wsEndpoint: resolveFogWsUrl(),
  });
}

export async function POST(req: Request) {
  try {
    const session = (await getServerSession()) ?? {
      userSub: 'demo-traveler-sub',
      email: 'aarav@fogshield.in',
      name: 'Aarav Verma',
    };
    const parsed = FogActionSchema.parse(await req.json());
    const container = await getServerContainer();

    if (parsed.action === 'REPORT_HAZARD') {
      const nowMs = Date.now();
      const isBlackSpot = (parsed.visibilityMeters ?? 100) < 50 || parsed.hazardType === 'PILE_UP';
      const hazard = await container.fogRepo.reportHazard(
        {
          hazardId: `HAZ-${nowMs.toString(36).toUpperCase()}`,
          corridorId: parsed.corridorId.toUpperCase(),
          hazardType: parsed.hazardType,
          severity: isBlackSpot ? 'CRITICAL' : 'HIGH',
          description: parsed.description,
          penaltyMin: parsed.hazardType === 'PILE_UP' || parsed.hazardType === 'STALLED_TRAIN' ? 25 : 20,
          visibilityMeters: parsed.visibilityMeters,
          reportedByUserSub: session.userSub,
          reportedAtMs: nowMs,
          expiresAt: Math.floor(nowMs / 1000) + 10800,
        },
        parsed.idempotencyKey ?? `${session.userSub}:HAZ:${nowMs}`,
      );

      let familyAlert = null;
      if (parsed.triggerSosFamilyAlert) {
        familyAlert = await publishSqsMessage('FAMILY_ALERT_QUEUE_URL', {
          type: 'CORRIDOR_SOS_FAMILY_NOTIFY',
          userSub: session.userSub,
          reporterName: session.name,
          hazard,
        });
      }

      return NextResponse.json({ ok: true, hazard, familyAlert }, { status: 201 });
    }

    if (parsed.action === 'SHIFT_DELIVERY_SLOTS') {
      const updatedOrders = await container.fogRepo.autoShiftDeliverySlots({
        userSub: session.userSub,
        delayMinutes: parsed.delayMinutes,
      });
      return NextResponse.json({ ok: true, updatedOrders });
    }

    const rerouted = await container.fogRepo.atomicLocalRerouteBridge({
      cityZone: parsed.cityZone,
      skuId: parsed.skuId,
      sourceOrderId: parsed.sourceOrderId,
      sourceOrderVersion: parsed.sourceOrderVersion,
      freedUnitId: parsed.freedUnitId,
      idempotencyKey:
        parsed.idempotencyKey ?? `${session.userSub}:REROUTE:${parsed.sourceOrderId}:${Date.now()}`,
    });

    return NextResponse.json({ ok: true, ...rerouted });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }
    const message = err instanceof Error ? err.message : 'Fog mode error';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
