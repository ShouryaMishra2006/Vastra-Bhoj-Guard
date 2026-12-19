import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import winterHistoryJson from '../../../../data/north_india_winter_history.json';
import deployedLiveEndpoints from '../../../../data/deployed_live_endpoints.json';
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
  demoTimeoutSeconds: z.number().int().min(5).max(60).optional(),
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

function getDeployedApiUrl(): string | null {
  const configured =
    process.env.BHOJGUARD_AWS_API_URL ||
    process.env.BHOJGUARD_API_URL ||
    process.env.BLOCKS_API_URL;
  // Amplify Hosting SSR runtime does not always expose app/branch env vars to
  // Next.js server route handlers, so production builds fall back to the
  // committed single-stack endpoint record in data/deployed_live_endpoints.json.
  const url =
    configured ||
    (process.env.NODE_ENV === 'production' ? deployedLiveEndpoints.awsHttpApiUrl : null);
  if (!url || url.includes('127.0.0.1') || url.includes('localhost')) return null;
  return url.replace(/\/$/, '');
}

export async function GET(req: NextRequest) {
  const batchId = req.nextUrl.searchParams.get('batchId');
  const deployedApi = getDeployedApiUrl();

  // Live Step Functions / DynamoDB batch status (OPEN -> CLAIMED / COMPOST_BIOGAS)
  if (batchId) {
    if (deployedApi) {
      try {
        const upstream = await fetch(`${deployedApi}/bhojguard/batch/${encodeURIComponent(batchId)}`, {
          cache: 'no-store',
        });
        const data = await upstream.json();
        return NextResponse.json(
          { dataSource: 'LIVE', ...data },
          { status: upstream.status, headers: { 'Cache-Control': 'no-store' } },
        );
      } catch {
        // Fall through to local repository status
      }
    }
    const container = await getServerContainer();
    const local = await container.bhojguardRepo.getBatch(batchId);
    return NextResponse.json(
      {
        batchId,
        found: Boolean(local),
        dataSource: 'REPLAY',
        batch: local,
        awsReceipt: { mode: 'LOCAL_FALLBACK', source: 'LOCAL_REPOSITORY' },
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const cityId = req.nextUrl.searchParams.get('cityId') || 'GORAKHPUR';
  const [weather, container] = await Promise.all([
    fetchLiveCityWeather(cityId),
    getServerContainer(),
  ]);
  const batches = await container.bhojguardRepo.listRecentBatches();
  return NextResponse.json(
    {
      weather,
      batches,
      historicalArchive: winterHistoryJson.records,
      archiveSource: winterHistoryJson.source,
      awsConnected: Boolean(deployedApi),
      dataSource: deployedApi ? 'LIVE' : 'REPLAY',
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST(req: NextRequest) {
  const startedMs = Date.now();
  try {
    const body = await req.json();
    const parsed = PostSchema.parse(body);
    const container = await getServerContainer();
    const deployedApi = getDeployedApiUrl();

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
      let explanation = buildBilingualExplanation(assessment);
      let audio: { en?: { audioUrl?: string; source?: string }; hi?: { audioUrl?: string; source?: string } } | null = null;
      let awsReceipt: Record<string, unknown> = {
        mode: 'LOCAL_FALLBACK',
        region: process.env.AWS_REGION || 'ap-southeast-1',
        executionArn: null,
        bedrockSource: explanation.source,
        factCheckPassed: explanation.factCheckPassed,
        pollyEnSource: 'BROWSER_SPEECH_FALLBACK',
        pollyHiSource: 'BROWSER_SPEECH_FALLBACK',
        latencyMs: Math.max(1, Date.now() - startedMs),
      };

      const batchId = parsed.batchId || `BATCH-${Date.now().toString(36).slice(-5).toUpperCase()}`;

      // When live AWS HTTP API is deployed, call the real Python Lambda + Step Functions + Bedrock + Polly
      if (deployedApi) {
        try {
          const upstream = await fetch(`${deployedApi}/bhojguard/evaluate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              batchId,
              foodClass: parsed.foodClass,
              containerDepth: parsed.containerDepth,
              hoursUnrefrigerated: parsed.hoursUnrefrigerated,
              pickupEtaMinutes: parsed.pickupEtaMinutes,
              ambientTempC,
              demoTimeoutSeconds: parsed.demoTimeoutSeconds,
            }),
          });
          if (upstream.ok) {
            const upData = await upstream.json();
            if (upData.explanation) {
              explanation = {
                english: upData.explanation.english,
                hindi: upData.explanation.hindi,
                source: upData.explanation.source,
                factCheckPassed: upData.explanation.fact_check_passed,
                factCheckNote: upData.explanation.fact_check_note,
              };
            }
            if (upData.audio) audio = upData.audio;
            if (upData.awsReceipt) {
              awsReceipt = { mode: 'LIVE_AWS', ...upData.awsReceipt };
            }
          }
        } catch {
          // Graceful fallback to local deterministic engine
        }
      }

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
        audio,
        awsReceipt,
        weather,
        dataSource: awsReceipt.mode === 'LIVE_AWS' ? 'LIVE' : 'REPLAY',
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

    // CLAIM_OR_ACTION: evaluate live Amazon Verified Permissions when deployed, else local Cedar parity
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

    if (deployedApi) {
      try {
        const upstream = await fetch(`${deployedApi}/bhojguard/claim`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            batchId: parsed.batchId,
            orgId: parsed.orgId,
            action: parsed.policyAction,
            recipientType: parsed.recipientType,
            pickupEtaMinutes: parsed.pickupEtaMinutes ?? assessment.pickupEtaMinutes,
            foodClass: assessment.foodClass,
            containerDepth: assessment.containerDepth,
            hoursUnrefrigerated: assessment.hoursUnrefrigerated,
            ambientTempC: assessment.ambientTempC,
          }),
        });
        const upData = await upstream.json();
        if (upstream.status === 403 || upstream.status === 200 || upstream.status === 409) {
          return NextResponse.json(
            {
              ok: upstream.ok,
              batchId: parsed.batchId,
              cedar: {
                decision: upData.cedar?.decision ?? (upstream.ok ? 'ALLOW' : 'DENY'),
                determiningPolicies: upData.cedar?.determining_policies ?? [],
                reasons: upData.cedar?.reasons ?? [upData.error || 'Policy evaluated via Amazon Verified Permissions.'],
                source: upData.cedar?.source ?? 'LIVE_AVP',
              },
              assessment,
              awsReceipt: upData.awsReceipt ?? { mode: 'LIVE_AWS', avpSource: 'LIVE_AVP' },
              error: upData.error ?? upData.cedar?.reasons?.[0],
            },
            { status: upstream.status },
          );
        }
      } catch {
        // Fall through to local Cedar parity evaluator
      }
    }

    const cedar = evaluateCedarPolicy({
      action: parsed.policyAction,
      assessment,
      recipientType: parsed.recipientType,
      pickupEtaMinutes: parsed.pickupEtaMinutes ?? assessment.pickupEtaMinutes,
    });

    const awsReceipt = {
      mode: 'LOCAL_FALLBACK',
      region: process.env.AWS_REGION || 'ap-southeast-1',
      avpSource: cedar.source,
      decision: cedar.decision,
      latencyMs: Math.max(1, Date.now() - startedMs),
    };

    if (cedar.decision !== 'ALLOW') {
      return NextResponse.json(
        {
          ok: false,
          batchId: parsed.batchId,
          cedar,
          assessment,
          awsReceipt,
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
      return NextResponse.json({ ok: true, batch: claimed, cedar, assessment, awsReceipt });
    }

    return NextResponse.json({ ok: true, batchId: parsed.batchId, cedar, assessment, awsReceipt });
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
