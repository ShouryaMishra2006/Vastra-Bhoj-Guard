import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  buildBilingualExplanation,
  evaluateCedarPolicy,
  evaluateFoodSafety,
  type ContainerDepth,
  type FoodClass,
} from '@/server/engines/bhojguard';
import { OptimisticConcurrencyError } from '@/server/domain/errors';
import { fetchLiveCityWeather } from '@/server/live/open-meteo';
import { getServerContainer } from '@/server/runtime';

const EvaluateSchema = z.object({
  action: z.literal('EVALUATE'),
  batchId: z.string().min(3).max(40).optional(),
  eventTitle: z.string().min(2).max(120).optional(),
  cityId: z.string().default('GORAKHPUR'),
  foodClass: z.enum(['DAIRY_PANEER', 'COOKED_RICE', 'DRY_MITHAI']),
  containerDepth: z.enum(['SHALLOW', 'MEDIUM', 'DEEP']).default('MEDIUM'),
  hoursUnrefrigerated: z.number().min(0).max(72),
  pickupEtaMinutes: z.number().int().min(0).max(1440).default(30),
  ambientTempC: z.number().min(-40).max(120).optional(),
  servingsCount: z.number().int().min(1).max(5000).default(80),
  persist: z.boolean().default(true),
});

const ClaimOrPolicySchema = z.object({
  action: z.literal('CLAIM_OR_ACTION'),
  batchId: z.string().min(3),
  policyAction: z.enum(['donate', 'claim', 'reheat', 'compost']),
  orgId: z.string().default('NGO-SEVA-GKP'),
  orgName: z.string().default('Gorakhpur Seva Rasoi'),
  recipientType: z.enum(['COMMUNITY_KITCHEN', 'ELDER_HOME', 'ORPHANAGE']).default('COMMUNITY_KITCHEN'),
  pickupEtaMinutes: z.number().int().min(0).max(1440).optional(),
  // Optional inline assessment params for immediate slider scenarios
  foodClass: z.enum(['DAIRY_PANEER', 'COOKED_RICE', 'DRY_MITHAI']).optional(),
  containerDepth: z.enum(['SHALLOW', 'MEDIUM', 'DEEP']).optional(),
  hoursUnrefrigerated: z.number().min(0).max(72).optional(),
  ambientTempC: z.number().min(-40).max(120).optional(),
});

const TimeoutSchema = z.object({
  action: z.literal('SIMULATE_TIMEOUT'),
  batchId: z.string().min(3),
});

const PostSchema = z.discriminatedUnion('action', [EvaluateSchema, ClaimOrPolicySchema, TimeoutSchema]);

export async function GET(req: NextRequest) {
  const cityId = req.nextUrl.searchParams.get('cityId') || 'GORAKHPUR';
  const [weather, container] = await Promise.all([
    fetchLiveCityWeather(cityId),
    getServerContainer(),
  ]);
  const batches = await container.bhojguardRepo.listRecentBatches();
  return NextResponse.json({
    weather,
    batches,
    dataSource: process.env.FOGSHIELD_USE_AWS === 'true' ? 'LIVE' : 'REPLAY',
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = PostSchema.parse(body);
    const container = await getServerContainer();

    if (parsed.action === 'EVALUATE') {
      const weather = await fetchLiveCityWeather(parsed.cityId);
      const ambientTempC = parsed.ambientTempC ?? weather.currentTempC;
      const assessment = evaluateFoodSafety({
        foodClass: parsed.foodClass as FoodClass,
        containerDepth: parsed.containerDepth as ContainerDepth,
        hoursUnrefrigerated: parsed.hoursUnrefrigerated,
        pickupEtaMinutes: parsed.pickupEtaMinutes,
        ambientTempC,
      });
      const explanation = buildBilingualExplanation(assessment);

      const batchId = parsed.batchId || `BATCH-${Date.now().toString(36).slice(-5).toUpperCase()}`;
      const status =
        assessment.verdict === 'DONATE_TIER_A'
          ? 'OPEN'
          : assessment.verdict === 'REHEAT_ONLY'
            ? 'CONTROLLED_REHEAT'
            : 'COMPOST_BIOGAS';

      const batch = {
        batchId,
        eventTitle: parsed.eventTitle || `${weather.cityName} Festive Wedding Buffet`,
        cityId: weather.cityId,
        foodClass: assessment.foodClass,
        servingsCount: parsed.servingsCount,
        status: status as 'OPEN' | 'CONTROLLED_REHEAT' | 'COMPOST_BIOGAS',
        verdict: assessment.verdict,
        remainingSafeMinutes: assessment.remainingSafeMinutes,
        workflowState: (status === 'OPEN' ? 'WAITING_FOR_NGO_CLAIM' : 'DIRECT_COMPOST') as
          | 'WAITING_FOR_NGO_CLAIM'
          | 'DIRECT_COMPOST',
        assessment,
        version: 1,
        updatedAtMs: Date.now(),
      };

      if (parsed.persist) {
        await container.bhojguardRepo.saveBatch(batch);
      }

      return NextResponse.json({
        ok: true,
        batch,
        assessment,
        explanation,
        weather,
        dataSource: process.env.FOGSHIELD_USE_AWS === 'true' ? 'LIVE' : 'REPLAY',
      });
    }

    if (parsed.action === 'SIMULATE_TIMEOUT') {
      const updated = await container.bhojguardRepo.timeoutBatchToCompost(parsed.batchId);
      return NextResponse.json({
        ok: true,
        batch: updated,
        message: 'Countdown expired without an NGO pickup — automatically routed to compost and bio-gas.',
      });
    }

    // CLAIM_OR_ACTION: always evaluate Cedar safety rules first
    const existing = await container.bhojguardRepo.getBatch(parsed.batchId);
    const assessment =
      parsed.foodClass !== undefined && parsed.hoursUnrefrigerated !== undefined
        ? evaluateFoodSafety({
            foodClass: parsed.foodClass,
            containerDepth: parsed.containerDepth ?? 'MEDIUM',
            hoursUnrefrigerated: parsed.hoursUnrefrigerated,
            pickupEtaMinutes: parsed.pickupEtaMinutes ?? 30,
            ambientTempC: parsed.ambientTempC ?? 12.0,
          })
        : existing?.assessment;

    if (!assessment) {
      return NextResponse.json({ error: `Food batch ${parsed.batchId} was not found.` }, { status: 404 });
    }

    const cedar = evaluateCedarPolicy({
      action: parsed.policyAction,
      assessment,
      recipientType: parsed.recipientType,
      pickupEtaMinutes: parsed.pickupEtaMinutes ?? assessment.pickupEtaMinutes,
    });

    if (cedar.decision !== 'ALLOW') {
      return NextResponse.json(
        {
          ok: false,
          batchId: parsed.batchId,
          cedar,
          assessment,
          error: cedar.reasons[0] || 'Blocked by food safety policy.',
        },
        { status: 403 },
      );
    }

    if (parsed.policyAction === 'claim' && existing) {
      const claimed = await container.bhojguardRepo.claimBatchConditionally({
        batchId: parsed.batchId,
        orgId: parsed.orgId,
        orgName: parsed.orgName,
      });
      return NextResponse.json({ ok: true, batch: claimed, cedar, assessment });
    }

    return NextResponse.json({ ok: true, batchId: parsed.batchId, cedar, assessment });
  } catch (err) {
    if (err instanceof OptimisticConcurrencyError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.errors.map((e) => e.message).join('; ') }, { status: 400 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to process food-safety request.' },
      { status: 400 },
    );
  }
}
