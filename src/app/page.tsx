'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  CloudFog,
  Compass,
  Flame,
  Leaf,
  MapPin,
  Recycle,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Timer,
  Users,
  Volume2,
  XCircle,
} from 'lucide-react';
import winterHistoryJson from '../../data/north_india_winter_history.json';
import { useSpeechAlerts } from '@/hooks/useSpeechAlerts';

type ScenarioId = 'paneer' | 'rice' | 'circular';
type FoodClassId = 'DAIRY_PANEER' | 'COOKED_RICE' | 'DRY_MITHAI';
type DepthId = 'SHALLOW' | 'MEDIUM' | 'DEEP';

interface RatkowskyMetrics {
  model: string;
  growthRatePerHour: number;
  doublingTimeHours: number | null;
  estimatedGenerations: number;
  log10Growth: number;
}

interface BhojGuardResponse {
  batch: {
    batchId: string;
    eventTitle: string;
    status: string;
    workflowState: string;
    remainingSafeMinutes: number;
  };
  assessment: {
    foodClass: FoodClassId;
    containerDepth: DepthId;
    hoursUnrefrigerated: number;
    pickupEtaMinutes: number;
    ambientTempC: number;
    inDangerZone: boolean;
    temperatureMultiplier: number;
    depthPenaltyMinutes: number;
    effectiveExposureMinutes: number;
    maxSafeMinutes: number;
    remainingSafeMinutes: number;
    timeoutSeconds: number;
    verdict: 'DONATE_TIER_A' | 'REHEAT_ONLY' | 'COMPOST_ONLY';
    recommendedRoute: string;
    bacillusCereusToxinRisk: boolean;
    reheatBlocked: boolean;
    borderlineMargin: boolean;
    regulatoryStandard: string;
    ratkowsky: RatkowskyMetrics;
    reasons: string[];
  };
  explanation: {
    english: string;
    hindi: string;
    factCheckNote: string;
  };
  audio?: {
    en?: { audioUrl?: string; source?: string; voiceId?: string };
    hi?: { audioUrl?: string; source?: string; voiceId?: string };
  } | null;
  awsReceipt?: {
    mode?: string;
    region?: string;
    executionArn?: string | null;
    bedrockSource?: string;
    factCheckPassed?: boolean;
    pollyEnSource?: string;
    pollyHiSource?: string;
    latencyMs?: number;
  };
  weather: {
    cityName: string;
    currentTempC: number;
    minTempC: number;
    maxTempC: number;
    visibilityMeters: number;
    dataSource: 'LIVE' | 'REPLAY';
  };
}

interface PolicyCheckResult {
  actionLabel: string;
  allowed: boolean;
  decision: 'ALLOW' | 'DENY';
  policies: string[];
  reason: string;
  remainingSafeMinutes: number;
  timeoutSeconds: number;
}

interface CircularWeatherSnapshot {
  cityName: string;
  currentTempC: number;
  minTempC: number;
  maxTempC: number;
  visibilityMeters: number;
  dataSource: 'LIVE' | 'REPLAY';
  corridorName: string;
  corridorVis: number;
  corridorSource: 'LIVE' | 'REPLAY';
  recommendedDelayShiftMin: number;
}

function SourceBadge({ source, label }: { source: 'LIVE' | 'REPLAY'; label?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold tracking-wide ${
        source === 'LIVE'
          ? 'bg-white/95 text-[#14532d] border border-emerald-300'
          : 'bg-white/95 text-[#9a3412] border border-orange-300'
      }`}
    >
      <span className={`h-2 w-2 rounded-full ${source === 'LIVE' ? 'bg-[#14532d]' : 'bg-[#9a3412]'}`} />
      {label ? `${label} · ` : ''}
      {source}
    </span>
  );
}

function formatTimeout(minutes: number): string {
  if (minutes <= 0) return '0 min (0s — Auto-Compost)';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const secs = minutes * 60;
  const hm = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  return `${hm} (${secs.toLocaleString()}s)`;
}

/**
 * Dark-text highlights on clean white cards (NOT light tinted boxes):
 *  - Safe to Donate -> Dark Green (#14532d)
 *  - Reheat Only    -> Dark Orange (#9a3412)
 *  - Compost Only   -> Dark Red (#7f1d1d)
 */
const VERDICT_META = {
  DONATE_TIER_A: {
    label: 'Safe to Donate Now',
    pillCls: 'bg-[#14532d] text-white',
    textCls: 'text-[#14532d]',
    borderLeftCls: 'border-l-4 border-[#14532d]',
    icon: CheckCircle2,
  },
  REHEAT_ONLY: {
    label: 'Reheat Immediately Only (Do Not Donate)',
    pillCls: 'bg-[#9a3412] text-white',
    textCls: 'text-[#9a3412]',
    borderLeftCls: 'border-l-4 border-[#9a3412]',
    icon: Flame,
  },
  COMPOST_ONLY: {
    label: 'Compost / Bio-Gas Only (Unsafe to Eat)',
    pillCls: 'bg-[#7f1d1d] text-white',
    textCls: 'text-[#7f1d1d]',
    borderLeftCls: 'border-l-4 border-[#7f1d1d]',
    icon: XCircle,
  },
};

const POLICY_EXPLANATIONS = [
  {
    id: 'forbid-donate-expired-batch',
    title: '1. Stop Expired Donations',
    plain:
      'Once the safe countdown hits 0 minutes (or food reaches its 4-hour / 2-hour discard limit), donating or claiming is strictly blocked so spoiled meals never reach anyone.',
  },
  {
    id: 'forbid-reheat-risky-rice',
    title: '2. Stop Reheating Risky Cooked Rice',
    plain:
      'Cooked rice left in the 4°C–60°C Danger Zone can form heat-stable Bacillus cereus toxins that boiling or reheating cannot destroy. Reheating is blocked and the rice goes straight to compost.',
  },
  {
    id: 'forbid-borderline-to-vulnerable-shelter',
    title: '3. Extra Margin for Elder Homes & Orphanages',
    plain:
      'Elder care homes and children’s orphanages need a stronger safety buffer. Any batch with less than 60 safe minutes left (or marked Reheat Only) is blocked from vulnerable shelters.',
  },
  {
    id: 'forbid-claim-without-valid-eta',
    title: '4. Pickup Drive Must Fit Inside Safe Time',
    plain:
      'An NGO driver can only claim a batch if their pickup travel time is greater than 0 and shorter than or equal to the remaining safe minutes.',
  },
] as const;

const HERO_IMAGE =
  'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=2000&q=80';
const BENTO_LEFT_IMAGE =
  'https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&w=1200&q=80';
const BENTO_TOP_RIGHT_IMAGE =
  'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=1000&q=80';
const BENTO_BOTTOM_RIGHT_IMAGE =
  'https://images.unsplash.com/photo-1483921020237-2ff51e8e4b22?auto=format&fit=crop&w=1000&q=80';

const DESTINATIONS = [
  {
    city: 'Manali',
    tag: 'Subzero · Snow & Fog',
    temp: '-4°C to 5°C',
    href: '/concierge',
    desc: 'FeatherLite 800-fill rentals, anti-slip boots & warming turmeric-ginger kits.',
    img: 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?auto=format&fit=crop&w=900&q=80',
  },
  {
    city: 'Gorakhpur & NH-27',
    tag: 'Festive Shaadi · Dense Fog',
    temp: '6°C to 18°C',
    href: '/fog-mode',
    desc: 'Wedding food-safety countdowns, < 50m fog advisories & auto-shifted hotel pickups.',
    img: 'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?auto=format&fit=crop&w=900&q=80',
  },
  {
    city: 'New Delhi & Yamuna Exp.',
    tag: 'Mild Winter · Circular Swap',
    temp: '5°C to 17°C',
    href: '/circular',
    desc: 'Wear, upgrade & pass-it-on winter coats with ₹35 hotel pickup & sanitization.',
    img: 'https://images.unsplash.com/photo-1454496522488-7a8e488e8606?auto=format&fit=crop&w=900&q=80',
  },
];

export default function HomePage() {
  const { speakAlert } = useSpeechAlerts();
  const [activeScenario, setActiveScenario] = useState<ScenarioId>('paneer');

  // Food-safety interactive inputs
  const [cityId, setCityId] = useState<'GORAKHPUR' | 'NEW_DELHI' | 'MANALI'>('GORAKHPUR');
  const [foodClass, setFoodClass] = useState<FoodClassId>('DAIRY_PANEER');
  const [containerDepth, setContainerDepth] = useState<DepthId>('SHALLOW');
  const [hoursOut, setHoursOut] = useState<number>(1.5);
  const [pickupEta, setPickupEta] = useState<number>(30);
  const [recipientType, setRecipientType] = useState<'COMMUNITY_KITCHEN' | 'ELDER_HOME' | 'ORPHANAGE'>('COMMUNITY_KITCHEN');
  const [activeArchiveId, setActiveArchiveId] = useState<string | null>(null);
  const [archiveOverrideTempC, setArchiveOverrideTempC] = useState<number | null>(null);
  const [result, setResult] = useState<BhojGuardResponse | null>(null);
  const [policyCheck, setPolicyCheck] = useState<PolicyCheckResult | null>(null);
  const [timeoutMsg, setTimeoutMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [liveTimeout, setLiveTimeout] = useState<{
    batchId: string;
    executionArn: string | null;
    armedAtMs: number;
    phase: 'ARMED' | 'CHECKING' | 'OPEN' | 'CLAIMED' | 'COMPOST_BIOGAS' | 'UNKNOWN';
    statusLabel: string;
    statusSource: string;
  } | null>(null);
  const [policyReceipt, setPolicyReceipt] = useState<{
    decision?: string;
    policies?: string[];
    source?: string;
    region?: string;
    latencyMs?: number;
    sfnTaskSuccessSent?: boolean;
  } | null>(null);

  const historicalRecords = winterHistoryJson.records;

  function playSummaryAudio(lang: 'en' | 'hi') {
    if (!result) return;
    const pollyTrack = lang === 'hi' ? result.audio?.hi : result.audio?.en;
    if (pollyTrack?.audioUrl) {
      const el = new Audio(pollyTrack.audioUrl);
      void el.play().catch(() => {
        speakAlert(lang === 'hi' ? result.explanation.hindi : result.explanation.english, true);
      });
      return;
    }
    speakAlert(lang === 'hi' ? result.explanation.hindi : result.explanation.english, true);
  }

  function applyHistoricalNight(rec: (typeof historicalRecords)[number]) {
    setActiveScenario(rec.recommendedFood === 'COOKED_RICE' ? 'rice' : 'paneer');
    setActiveArchiveId(rec.id);
    setArchiveOverrideTempC(rec.ambientTempC);
    setFoodClass(rec.recommendedFood as FoodClassId);
    setContainerDepth(rec.recommendedDepth as DepthId);
    setHoursOut(rec.recommendedHours);
    setPickupEta(30);
    if (rec.cityId === 'GORAKHPUR' || rec.cityId === 'NEW_DELHI' || rec.cityId === 'MANALI') {
      setCityId(rec.cityId);
    }
  }

  // Scenario 3 state (Circular + Weather + Fog Pickup)
  const [circularSnap, setCircularSnap] = useState<CircularWeatherSnapshot | null>(null);
  const [selectedCycle, setSelectedCycle] = useState<0 | 1 | 2>(0);
  const [pickupShifted, setPickupShifted] = useState(false);

  // Create a Trip section state (saved to Personal Space)
  const [tripCity, setTripCity] = useState<'MANALI' | 'GORAKHPUR' | 'NEW_DELHI' | 'SHIMLA'>('MANALI');
  const [tripArrival, setTripArrival] = useState(() => new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10));
  const [tripDeparture, setTripDeparture] = useState(() => new Date(Date.now() + 6 * 86400_000).toISOString().slice(0, 10));
  const [tripName, setTripName] = useState('');
  const [createdTripMsg, setCreatedTripMsg] = useState<string | null>(null);
  const [creatingTrip, setCreatingTrip] = useState(false);

  async function handleCreateTrip(e: React.FormEvent) {
    e.preventDefault();
    setCreatingTrip(true);
    setCreatedTripMsg(null);
    try {
      const res = await fetch('/api/personal-space', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CREATE_TRIP',
          destinationCity: tripCity,
          arrivalDate: tripArrival,
          departureDate: tripDeparture,
          tripTitle: tripName.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setTripName('');
        setCreatedTripMsg(
          `Trip "${data.trip.tripTitle}" (${data.trip.arrivalDate} → ${data.trip.departureDate}) saved to your Personal Space!`,
        );
      }
    } finally {
      setCreatingTrip(false);
    }
  }

  const runBhojGuard = useCallback(
    async (opts: {
      fc: FoodClassId;
      depth: DepthId;
      hours: number;
      eta: number;
      city: 'GORAKHPUR' | 'NEW_DELHI' | 'MANALI';
      batchId: string;
      overrideTempC?: number | null;
    }) => {
      setLoading(true);
      setPolicyCheck(null);
      setTimeoutMsg(null);
      try {
        const res = await fetch('/api/bhojguard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'EVALUATE',
            batchId: opts.batchId,
            cityId: opts.city,
            foodClass: opts.fc,
            containerDepth: opts.depth,
            hoursUnrefrigerated: opts.hours,
            pickupEtaMinutes: opts.eta,
            ambientTempC: opts.overrideTempC ?? undefined,
            servingsCount: opts.fc === 'DAIRY_PANEER' ? 95 : 120,
          }),
        });
        const data = (await res.json()) as BhojGuardResponse;
        if (res.ok) setResult(data);
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (activeScenario === 'paneer' || activeScenario === 'rice') {
      void runBhojGuard({
        fc: foodClass,
        depth: containerDepth,
        hours: hoursOut,
        eta: pickupEta,
        city: cityId,
        batchId: foodClass === 'COOKED_RICE' ? 'BATCH-SHAADI-RICE-02' : 'BATCH-SHAADI-PANEER-01',
        overrideTempC: archiveOverrideTempC,
      });
    }
  }, [activeScenario, foodClass, containerDepth, hoursOut, pickupEta, cityId, archiveOverrideTempC, runBhojGuard]);

  useEffect(() => {
    if (activeScenario !== 'circular') return;
    let active = true;
    async function loadCircularLive() {
      const [weatherRes, fogRes] = await Promise.all([
        fetch('/api/bhojguard?cityId=MANALI'),
        fetch('/api/fog-mode?corridorId=GKP-NDLS-NH27'),
      ]);
      const wData = await weatherRes.json();
      const fData = await fogRes.json();
      if (!active) return;
      setCircularSnap({
        cityName: wData.weather?.cityName ?? 'Manali',
        currentTempC: wData.weather?.currentTempC ?? -1,
        minTempC: wData.weather?.minTempC ?? -4,
        maxTempC: wData.weather?.maxTempC ?? 5,
        visibilityMeters: wData.weather?.visibilityMeters ?? 80,
        dataSource: wData.weather?.dataSource ?? 'REPLAY',
        corridorName: fData.liveCorridor?.corridorName ?? 'NH-27 (Gorakhpur – Lucknow)',
        corridorVis: fData.liveCorridor?.visibilityMeters ?? 32,
        corridorSource: fData.liveCorridor?.dataSource ?? 'REPLAY',
        recommendedDelayShiftMin: fData.liveCorridor?.recommendedDelayShiftMin ?? 45,
      });
    }
    void loadCircularLive();
    return () => {
      active = false;
    };
  }, [activeScenario]);

  async function testSafetyPolicy(policyAction: 'donate' | 'claim' | 'reheat' | 'compost', actionLabel: string) {
    if (!result) return;
    setPolicyReceipt(null);
    const res = await fetch('/api/bhojguard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'CLAIM_OR_ACTION',
        batchId: result.batch.batchId,
        policyAction,
        recipientType,
        pickupEtaMinutes: pickupEta,
        foodClass: result.assessment.foodClass,
        containerDepth: result.assessment.containerDepth,
        hoursUnrefrigerated: result.assessment.hoursUnrefrigerated,
        ambientTempC: result.assessment.ambientTempC,
      }),
    });
    const data = await res.json();
    const allowed = res.ok && data.cedar?.decision === 'ALLOW';
    const remMin = data.assessment?.remainingSafeMinutes ?? result.assessment.remainingSafeMinutes;
    setPolicyReceipt({
      decision: data.cedar?.decision,
      policies: data.cedar?.determiningPolicies,
      source: data.cedar?.source,
      region: data.awsReceipt?.region,
      latencyMs: data.awsReceipt?.latencyMs,
      sfnTaskSuccessSent: data.awsReceipt?.sfnTaskSuccessSent,
    });
    setPolicyCheck({
      actionLabel,
      allowed,
      decision: allowed ? 'ALLOW' : 'DENY',
      policies: data.cedar?.determiningPolicies ?? ['safety-rule'],
      reason: data.cedar?.reasons?.[0] ?? data.error ?? 'Safety check complete.',
      remainingSafeMinutes: remMin,
      timeoutSeconds: remMin * 60,
    });
  }

  async function armLiveTimeoutDemo() {
    const batchId = `BATCH-10S-${Date.now().toString(36).toUpperCase()}`;
    setLoading(true);
    setPolicyCheck(null);
    setPolicyReceipt(null);
    setTimeoutMsg(null);
    try {
      const res = await fetch('/api/bhojguard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'EVALUATE',
          batchId,
          cityId,
          foodClass,
          containerDepth,
          hoursUnrefrigerated: Math.min(hoursOut, 1.0),
          pickupEtaMinutes: 30,
          ambientTempC: archiveOverrideTempC ?? undefined,
          demoTimeoutSeconds: 10,
        }),
      });
      const data = (await res.json()) as BhojGuardResponse;
      if (res.ok) {
        setResult(data);
        const receipt = data.awsReceipt;
        const live = receipt?.mode === 'LIVE_AWS' && Boolean(receipt.executionArn);
        setLiveTimeout({
          batchId,
          executionArn: receipt?.executionArn ?? null,
          armedAtMs: Date.now(),
          phase: live ? 'ARMED' : 'UNKNOWN',
          statusLabel: live
            ? 'Step Functions waitForTaskToken armed with a 10-second timer. Leave unclaimed and Catch(States.Timeout) invokes timeout_handler to route it to COMPOST_BIOGAS.'
            : 'Live AWS API is not configured in this preview, so the 10-second timer was evaluated by the local deterministic fallback.',
          statusSource: receipt?.mode || 'LOCAL_FALLBACK',
        });
      }
    } finally {
      setLoading(false);
    }
  }

  async function refreshLiveTimeoutStatus() {
    if (!liveTimeout) return;
    setLiveTimeout((prev) => (prev ? { ...prev, phase: 'CHECKING', statusLabel: 'Reading FoodBatchesTable from AWS...' } : prev));
    try {
      const res = await fetch(`/api/bhojguard?batchId=${encodeURIComponent(liveTimeout.batchId)}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      const status: string | null = data.status ?? data.batch?.status ?? null;
      const nextPhase: 'OPEN' | 'CLAIMED' | 'COMPOST_BIOGAS' | 'UNKNOWN' =
        status === 'COMPOST_BIOGAS'
          ? 'COMPOST_BIOGAS'
          : status === 'CLAIMED'
            ? 'CLAIMED'
            : status === 'OPEN'
              ? 'OPEN'
              : 'UNKNOWN';
      const elapsedSec = Math.round((Date.now() - liveTimeout.armedAtMs) / 1000);
      setLiveTimeout((prev) =>
        prev
          ? {
              ...prev,
              phase: nextPhase,
              statusLabel: status
                ? `${status}${data.workflowState ? ` · ${data.workflowState}` : ''} (checked ${elapsedSec}s after arming)`
                : data.error || 'Batch not visible in the live table yet — wait until the 10s timer elapses and refresh.',
              statusSource: data.dataSource === 'LIVE' ? 'LIVE_DYNAMODB' : 'LOCAL_FALLBACK',
            }
          : prev,
      );
      if (status === 'COMPOST_BIOGAS') {
        setResult((prev) =>
          prev && prev.batch.batchId === liveTimeout.batchId
            ? {
                ...prev,
                batch: {
                  ...prev.batch,
                  status: 'COMPOST_BIOGAS',
                  workflowState: 'TIMED_OUT_TO_COMPOST',
                  remainingSafeMinutes: 0,
                },
              }
            : prev,
        );
      }
    } catch {
      setLiveTimeout((prev) =>
        prev ? { ...prev, phase: 'UNKNOWN', statusLabel: 'Could not read batch status right now.' } : prev,
      );
    }
  }

  async function simulateCountdownTimeout() {
    if (!result) return;
    const res = await fetch('/api/bhojguard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'SIMULATE_TIMEOUT',
        batchId: result.batch.batchId,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setTimeoutMsg(data.message);
      setPolicyCheck({
        actionLabel: 'Unclaimed Timeout → Auto-Compost',
        allowed: true,
        decision: 'ALLOW',
        policies: ['auto-compost-timeout'],
        reason: 'The safe countdown reached 0 minutes without an NGO pickup, so the batch was automatically routed to compost and bio-gas.',
        remainingSafeMinutes: 0,
        timeoutSeconds: 0,
      });
      setResult((prev) =>
        prev
          ? {
              ...prev,
              batch: {
                ...prev.batch,
                status: 'COMPOST_BIOGAS',
                workflowState: 'TIMED_OUT_TO_COMPOST',
                remainingSafeMinutes: 0,
              },
              assessment: {
                ...prev.assessment,
                verdict: 'COMPOST_ONLY',
                remainingSafeMinutes: 0,
                timeoutSeconds: 0,
              },
            }
          : prev,
      );
    }
  }

  function selectScenario(id: ScenarioId) {
    setActiveScenario(id);
    setActiveArchiveId(null);
    setArchiveOverrideTempC(null);
    setPolicyCheck(null);
    setTimeoutMsg(null);
    if (id === 'paneer') {
      setCityId('GORAKHPUR');
      setFoodClass('DAIRY_PANEER');
      setContainerDepth('SHALLOW');
      setHoursOut(1.5);
      setPickupEta(30);
    } else if (id === 'rice') {
      setCityId('NEW_DELHI');
      setFoodClass('COOKED_RICE');
      setContainerDepth('DEEP');
      setHoursOut(2.5);
      setPickupEta(25);
    } else {
      setPickupShifted(false);
      setSelectedCycle(0);
    }
  }

  const verdictInfo = result ? VERDICT_META[result.assessment.verdict] : null;
  const VerdictIcon = verdictInfo?.icon ?? ShieldCheck;

  const cyclePricing = [
    { cycle: 0, label: 'First Trip (Brand New)', rentInr: 680, note: 'Fresh from local store · ₹35 hotel pickup & sanitization' },
    { cycle: 1, label: 'Second Trip (Freshly Sanitized)', rentInr: 540, note: '20% circular discount · Steam-sanitized & quality checked' },
    { cycle: 2, label: 'Third+ Trip (Quality Floor Cap)', rentInr: 470, note: 'Protected quality floor cap (₹470) — never rented worn out' },
  ] as const;

  // Determine which of the 4 policies are currently triggered by the active inputs
  const triggeredPolicyIds = new Set<string>();
  if (result) {
    const a = result.assessment;
    if (a.verdict === 'COMPOST_ONLY' || a.remainingSafeMinutes <= 0) {
      triggeredPolicyIds.add('forbid-donate-expired-batch');
    }
    if (a.foodClass === 'COOKED_RICE' && (a.bacillusCereusToxinRisk || a.reheatBlocked || a.hoursUnrefrigerated >= 2)) {
      triggeredPolicyIds.add('forbid-reheat-risky-rice');
    }
    if (
      (recipientType === 'ELDER_HOME' || recipientType === 'ORPHANAGE') &&
      (a.borderlineMargin || a.verdict !== 'DONATE_TIER_A' || a.remainingSafeMinutes < 60)
    ) {
      triggeredPolicyIds.add('forbid-borderline-to-vulnerable-shelter');
    }
    if (pickupEta <= 0 || pickupEta > a.remainingSafeMinutes) {
      triggeredPolicyIds.add('forbid-claim-without-valid-eta');
    }
  }

  return (
    <div className="space-y-12 pb-12">
      {/* Editorial Alpine Hero + Overlapping White Control Bar */}
      <section className="relative">
        <div
          className="relative overflow-hidden rounded-[2rem] bg-slate-900 text-white shadow-xl"
          style={{
            backgroundImage: `linear-gradient(180deg, rgba(11,17,28,0.45) 0%, rgba(11,17,28,0.35) 55%, rgba(11,17,28,0.72) 100%), url("${HERO_IMAGE}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        >
          <div className="px-6 pt-12 pb-24 sm:px-12 sm:pt-16 sm:pb-28">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1 text-xs font-semibold backdrop-blur-md">
                <MapPin className="h-3.5 w-3.5" />
                Gorakhpur · New Delhi · Manali · Zero Sign-In Required
              </span>
              {result && <SourceBadge source={result.weather.dataSource} label={result.weather.cityName} />}
            </div>

            <h1 className="mt-8 text-5xl font-black tracking-tight sm:text-7xl lg:text-8xl leading-[0.95] uppercase">
              WINTER
            </h1>
            <p className="mt-3 max-w-xl text-lg font-medium text-white/95 sm:text-xl">
              Festive journeys &amp; wedding meals shaped by clear safety. Winter air isn&apos;t a fridge — 4°C to 60°C is still the Danger Zone.
            </p>
          </div>
        </div>

        {/* Floating White Search / Scenario Bar overlapping hero bottom edge */}
        <div className="relative z-10 mx-auto -mt-12 max-w-5xl rounded-2xl border border-neutral-200 bg-white p-3 shadow-xl sm:p-4">
          <div className="grid items-center gap-3 md:grid-cols-4">
            <label className="block border-b md:border-b-0 md:border-r border-neutral-200 px-3 py-1">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Place</span>
              <select
                value={cityId}
                onChange={(e) => setCityId(e.target.value as 'GORAKHPUR' | 'NEW_DELHI' | 'MANALI')}
                className="mt-0.5 w-full bg-transparent text-sm font-bold text-neutral-950 focus:outline-none"
              >
                <option value="GORAKHPUR">Gorakhpur (Wedding Hub)</option>
                <option value="NEW_DELHI">New Delhi (NCR)</option>
                <option value="MANALI">Manali (Subzero)</option>
              </select>
            </label>

            <label className="block border-b md:border-b-0 md:border-r border-neutral-200 px-3 py-1">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Scenario</span>
              <select
                value={activeScenario}
                onChange={(e) => selectScenario(e.target.value as ScenarioId)}
                className="mt-0.5 w-full bg-transparent text-sm font-bold text-neutral-950 focus:outline-none"
              >
                <option value="paneer">1. Wedding Paneer Slider</option>
                <option value="rice">2. Cooked Rice Toxin Guard</option>
                <option value="circular">3. Circular Wear &amp; Fog Pickup</option>
              </select>
            </label>

            <label className="block border-b md:border-b-0 md:border-r border-neutral-200 px-3 py-1">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Recipient</span>
              <select
                value={recipientType}
                onChange={(e) => setRecipientType(e.target.value as 'COMMUNITY_KITCHEN' | 'ELDER_HOME' | 'ORPHANAGE')}
                className="mt-0.5 w-full bg-transparent text-sm font-bold text-neutral-950 focus:outline-none"
              >
                <option value="COMMUNITY_KITCHEN">Community Kitchen</option>
                <option value="ELDER_HOME">Elder Care Home</option>
                <option value="ORPHANAGE">Children&apos;s Orphanage</option>
              </select>
            </label>

            <div className="px-1">
              <button
                type="button"
                onClick={() => {
                  const el = document.getElementById('interactive-studio');
                  el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className="w-full rounded-xl bg-neutral-950 px-5 py-3 text-sm font-bold text-white transition hover:bg-neutral-800"
              >
                Open Live Check
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Editorial Bento Section — "Cold Air. Clear Direction." */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-4xl font-extrabold tracking-tight text-neutral-950 sm:text-5xl">
            Cold Air. Clear Direction.
          </h2>
          <p className="max-w-md text-sm text-neutral-600">
            Pick any scenario below to check wedding food safety, cooked rice toxin protection, or circular winter wear right away.
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-12">
          <button
            type="button"
            onClick={() => selectScenario('paneer')}
            className={`group relative flex flex-col overflow-hidden rounded-3xl border bg-white text-left shadow-sm transition lg:col-span-7 ${
              activeScenario === 'paneer'
                ? 'border-neutral-950 ring-2 ring-neutral-950'
                : 'border-neutral-200 hover:border-neutral-400'
            }`}
          >
            <div
              className="h-64 sm:h-80 w-full bg-slate-800 bg-cover bg-center transition duration-500 group-hover:scale-[1.02]"
              style={{
                backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.12) 0%, rgba(0,0,0,0.45) 100%), url("${BENTO_LEFT_IMAGE}")`,
              }}
            >
              <div className="flex h-full flex-col justify-between p-5 text-white">
                <span className="w-fit rounded-full bg-black/55 px-3 py-1 text-xs font-bold backdrop-blur-sm">
                  Scenario 1 · Interactive Slider
                </span>
                <span className="text-xs font-semibold opacity-90">
                  Slide 1.5 hrs → 4.5 hrs · Test vessel depth, live safety block &amp; auto-compost timeout
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between bg-white px-6 py-4">
              <div>
                <div className="text-lg font-bold text-neutral-950">Wedding Paneer Buffet Window</div>
                <div className="text-xs text-neutral-600">FSANZ/FDA 2-Hour / 4-Hour Rule + live winter air temperature</div>
              </div>
              <ArrowUpRight className="h-5 w-5 text-neutral-900" />
            </div>
          </button>

          <div className="grid gap-5 lg:col-span-5">
            <button
              type="button"
              onClick={() => selectScenario('rice')}
              className={`group flex flex-col overflow-hidden rounded-3xl border bg-white text-left shadow-sm transition ${
                activeScenario === 'rice'
                  ? 'border-neutral-950 ring-2 ring-neutral-950'
                  : 'border-neutral-200 hover:border-neutral-400'
              }`}
            >
              <div
                className="h-36 w-full bg-slate-800 bg-cover bg-center transition duration-500 group-hover:scale-[1.02]"
                style={{
                  backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.5) 100%), url("${BENTO_TOP_RIGHT_IMAGE}")`,
                }}
              >
                <div className="p-4">
                  <span className="rounded-full bg-black/55 px-3 py-1 text-xs font-bold text-white backdrop-blur-sm">
                    Scenario 2 · Toxin Guard
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between bg-white px-5 py-3.5">
                <div>
                  <div className="text-base font-bold text-neutral-950">Cooked Rice Reheat Block</div>
                  <div className="text-xs text-neutral-600">Blocks reheating heat-stable Bacillus cereus toxins</div>
                </div>
                <ArrowUpRight className="h-5 w-5 text-neutral-900" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => selectScenario('circular')}
              className={`group flex flex-col overflow-hidden rounded-3xl border bg-white text-left shadow-sm transition ${
                activeScenario === 'circular'
                  ? 'border-neutral-950 ring-2 ring-neutral-950'
                  : 'border-neutral-200 hover:border-neutral-400'
              }`}
            >
              <div
                className="h-36 w-full bg-slate-800 bg-cover bg-center transition duration-500 group-hover:scale-[1.02]"
                style={{
                  backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.5) 100%), url("${BENTO_BOTTOM_RIGHT_IMAGE}")`,
                }}
              >
                <div className="p-4">
                  <span className="rounded-full bg-black/55 px-3 py-1 text-xs font-bold text-white backdrop-blur-sm">
                    Scenario 3 · Circular &amp; Fog
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between bg-white px-5 py-3.5">
                <div>
                  <div className="text-base font-bold text-neutral-950">Wear, Pass-It-On &amp; Fog Pickup</div>
                  <div className="text-xs text-neutral-600">Cycle 0 → 1 → 2+ gear + fog-shifted hotel slots</div>
                </div>
                <ArrowUpRight className="h-5 w-5 text-neutral-900" />
              </div>
            </button>
          </div>
        </div>
      </section>

      {/* Active Interactive Scenario Studio */}
      <section
        id="interactive-studio"
        className="rounded-3xl border border-neutral-200 bg-white p-6 sm:p-8 shadow-sm space-y-8"
      >
        {activeScenario === 'paneer' || activeScenario === 'rice' ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-4">
              <div>
                <h3 className="text-2xl font-extrabold tracking-tight text-neutral-950">
                  {foodClass === 'COOKED_RICE'
                    ? 'Cooked Rice Heat-Stable Toxin Guard'
                    : foodClass === 'DRY_MITHAI'
                      ? 'Festive Dry Mithai Safety Window'
                      : 'Wedding Paneer Buffet Safety Window'}
                </h3>
                <p className="mt-1 text-sm text-neutral-600">
                  Uses the published FSANZ/FDA 2-Hour / 4-Hour Rule, USDA &gt; 32°C 1-Hour Rule, FDA §3-501.15 vessel depth check, and Ratkowsky (1982) / USDA ComBase growth model.
                </p>
              </div>
              {result && (
                <div className="flex flex-wrap items-center gap-2">
                  <SourceBadge
                    source={activeArchiveId ? 'REPLAY' : result.weather.dataSource}
                    label={activeArchiveId ? 'Historical Archive' : 'Live Weather'}
                  />
                  <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-bold text-neutral-900">
                    {activeArchiveId
                      ? `${historicalRecords.find((r) => r.id === activeArchiveId)?.cityName} (${historicalRecords.find((r) => r.id === activeArchiveId)?.date}): ${result.assessment.ambientTempC}°C`
                      : `${result.weather.cityName}: ${result.assessment.ambientTempC}°C`}
                  </span>
                </div>
              )}
            </div>

            {/* 5 Real Open-Meteo Historical North-India Wedding Night Presets */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold uppercase tracking-wider text-neutral-500">
                  Replay 5 Real Archived North-India Festive Nights (Open-Meteo ERA5 Archive)
                </span>
                {activeArchiveId && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveArchiveId(null);
                      setArchiveOverrideTempC(null);
                    }}
                    className="font-bold text-neutral-900 underline"
                  >
                    Return to Live Weather
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {historicalRecords.map((rec) => {
                  const selected = activeArchiveId === rec.id;
                  return (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => applyHistoricalNight(rec)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                        selected
                          ? 'border-neutral-950 bg-neutral-950 text-white'
                          : 'border-neutral-300 bg-[#f7f6f2] text-neutral-800 hover:border-neutral-500 hover:bg-white'
                      }`}
                    >
                      {rec.cityName} · {rec.date} ({rec.ambientTempC}°C)
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              {/* Left Column: Inputs & Action Buttons */}
              <div className="space-y-5 rounded-2xl border border-neutral-200 bg-[#f7f6f2] p-5">
                {/* Food Type Selector */}
                <div>
                  <span className="block text-xs font-bold uppercase tracking-wider text-neutral-600">
                    Food Type
                  </span>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'DAIRY_PANEER', label: 'Paneer / Dairy' },
                        { id: 'COOKED_RICE', label: 'Cooked Rice' },
                        { id: 'DRY_MITHAI', label: 'Dry Mithai' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFoodClass(f.id)}
                        className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                          foodClass === f.id
                            ? 'border-neutral-950 bg-neutral-950 text-white'
                            : 'border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-100'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Container Depth Selector (FDA §3-501.15) */}
                <div>
                  <span className="block text-xs font-bold uppercase tracking-wider text-neutral-600">
                    Container / Vessel Depth (FDA §3-501.15 Cooling Check)
                  </span>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'SHALLOW', label: 'Shallow Tray', sub: '≤ 5 cm (0m lag)' },
                        { id: 'MEDIUM', label: 'Medium Dish', sub: '5–10 cm (+15m)' },
                        { id: 'DEEP', label: 'Deep Degchi', sub: '> 10 cm (+30m)' },
                      ] as const
                    ).map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setContainerDepth(d.id)}
                        className={`rounded-xl border px-2.5 py-2 text-left transition ${
                          containerDepth === d.id
                            ? 'border-neutral-950 bg-neutral-950 text-white'
                            : 'border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-100'
                        }`}
                      >
                        <div className="text-xs font-bold">{d.label}</div>
                        <div className={`text-[11px] ${containerDepth === d.id ? 'text-neutral-300' : 'text-neutral-500'}`}>
                          {d.sub}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Hours Unrefrigerated Slider */}
                <div>
                  <div className="flex items-center justify-between text-sm font-bold">
                    <span>Hours Left Unrefrigerated</span>
                    <span className="rounded-full bg-neutral-950 px-3 py-0.5 text-xs text-white">
                      {hoursOut.toFixed(1)} hrs
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={5.5}
                    step={0.5}
                    value={hoursOut}
                    onChange={(e) => setHoursOut(Number(e.target.value))}
                    className="mt-2.5 w-full accent-neutral-950"
                  />
                  <div className="mt-1.5 flex justify-between text-xs text-neutral-600">
                    <button type="button" onClick={() => setHoursOut(1.5)} className="underline font-semibold text-[#14532d]">
                      1.5 hrs (Safe)
                    </button>
                    <button type="button" onClick={() => setHoursOut(2.5)} className="underline font-semibold text-[#9a3412]">
                      2.5 hrs (Tight)
                    </button>
                    <button type="button" onClick={() => setHoursOut(4.5)} className="underline font-semibold text-[#7f1d1d]">
                      4.5 hrs (Expired)
                    </button>
                  </div>
                </div>

                {/* Pickup ETA Slider */}
                <div>
                  <div className="flex items-center justify-between text-sm font-bold">
                    <span>NGO Pickup Travel Time</span>
                    <span>{pickupEta} min</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={150}
                    step={5}
                    value={pickupEta}
                    onChange={(e) => setPickupEta(Number(e.target.value))}
                    className="mt-2 w-full accent-neutral-950"
                  />
                </div>

                {/* Action Buttons */}
                <div className="space-y-2 pt-1">
                  <div className="text-xs font-bold uppercase tracking-wider text-neutral-600">
                    Test Safety Rules &amp; Automatic Expiry
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => testSafetyPolicy('donate', 'Donate Anyway')}
                      className="rounded-full bg-neutral-950 px-4 py-2 text-xs font-bold text-white hover:bg-neutral-800"
                    >
                      Donate Anyway (Test Rule)
                    </button>
                    <button
                      type="button"
                      onClick={() => testSafetyPolicy('claim', 'NGO Claim Pickup')}
                      className="rounded-full border border-neutral-950 bg-white px-4 py-2 text-xs font-bold text-neutral-950 hover:bg-neutral-100"
                    >
                      Test NGO Claim (Check ETA)
                    </button>
                    <button
                      type="button"
                      onClick={() => testSafetyPolicy('reheat', 'Try to Reheat')}
                      className="rounded-full bg-[#7f1d1d] px-4 py-2 text-xs font-bold text-white hover:bg-red-950"
                    >
                      Try to Reheat
                    </button>
                    <button
                      type="button"
                      onClick={simulateCountdownTimeout}
                      className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-4 py-2 text-xs font-bold text-neutral-900 hover:bg-neutral-100"
                    >
                      <Leaf className="h-3.5 w-3.5 text-[#14532d]" />
                      Simulate Unclaimed Timeout → Compost
                    </button>
                    <button
                      type="button"
                      onClick={() => void armLiveTimeoutDemo()}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#14532d] px-4 py-2 text-xs font-bold text-white hover:opacity-90"
                    >
                      <Timer className="h-3.5 w-3.5" />
                      Arm 10-second AWS Timeout Demo
                    </button>
                  </div>

                  {liveTimeout && (
                    <div className="rounded-xl border border-neutral-200 bg-[#f7f6f2] p-3.5 text-xs space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-extrabold text-neutral-950">
                          Live Timeout Walkthrough · {liveTimeout.batchId}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold text-white ${
                            liveTimeout.phase === 'COMPOST_BIOGAS'
                              ? 'bg-[#7f1d1d]'
                              : liveTimeout.phase === 'CLAIMED'
                                ? 'bg-[#14532d]'
                                : liveTimeout.phase === 'ARMED' || liveTimeout.phase === 'OPEN'
                                  ? 'bg-[#9a3412]'
                                  : 'bg-neutral-600'
                          }`}
                        >
                          {liveTimeout.phase.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="text-neutral-700">{liveTimeout.statusLabel}</p>
                      <div className="font-mono text-[11px] text-neutral-500">
                        Source: {liveTimeout.statusSource}
                        {liveTimeout.executionArn
                          ? ` · SFN ${liveTimeout.executionArn.split(':').slice(-1)[0]}`
                          : ''}
                      </div>
                      <button
                        type="button"
                        onClick={() => void refreshLiveTimeoutStatus()}
                        disabled={liveTimeout.phase === 'CHECKING'}
                        className="rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-bold text-neutral-900 hover:bg-neutral-100 disabled:opacity-60"
                      >
                        {liveTimeout.phase === 'CHECKING' ? 'Checking...' : 'Refresh Batch Status from AWS'}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Clean White Verdict Card with Dark Text Highlights Only */}
              <div className="space-y-4">
                {loading && !result ? (
                  <div className="rounded-2xl border border-neutral-200 bg-white p-6 text-sm text-neutral-500">
                    Checking live weather, regulatory limits &amp; bacterial growth rate...
                  </div>
                ) : result && verdictInfo ? (
                  <>
                    {/* Clean White Box — Only Verdict Label + EN/HI Descriptions Have Dark Color Highlights */}
                    <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span
                          className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-extrabold ${verdictInfo.pillCls}`}
                        >
                          <VerdictIcon className="h-4 w-4 shrink-0" />
                          {verdictInfo.label}
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3 py-1 text-xs font-extrabold text-neutral-950">
                          <Clock className="h-3.5 w-3.5" />
                          {result.assessment.remainingSafeMinutes} min safe left
                        </span>
                      </div>

                      {/* Prominent Remaining Safe Minutes + Auto-Compost Timeout Strip */}
                      <div className="grid grid-cols-2 gap-3 rounded-xl border border-neutral-200 bg-[#f7f6f2] p-3 text-xs">
                        <div>
                          <div className="text-neutral-500 font-semibold">Remaining Safe Minutes</div>
                          <div className={`mt-0.5 text-lg font-black ${verdictInfo.textCls}`}>
                            {result.assessment.remainingSafeMinutes} min
                          </div>
                        </div>
                        <div>
                          <div className="text-neutral-500 font-semibold flex items-center gap-1">
                            <Timer className="h-3.5 w-3.5" /> Auto-Compost Timeout
                          </div>
                          <div className="mt-0.5 text-sm font-extrabold text-neutral-950">
                            {formatTimeout(result.assessment.remainingSafeMinutes)}
                          </div>
                        </div>
                      </div>

                      {/* English & Hindi Descriptions — Dark Green / Dark Orange / Dark Red text & left bar on white */}
                      <div className={`pl-3.5 py-1 ${verdictInfo.borderLeftCls}`}>
                        <p className={`text-sm font-semibold leading-relaxed ${verdictInfo.textCls}`}>
                          {result.explanation.english}
                        </p>
                      </div>

                      <div className={`pl-3.5 py-1 ${verdictInfo.borderLeftCls}`}>
                        <p className={`font-hindi text-sm font-semibold leading-relaxed ${verdictInfo.textCls}`}>
                          {result.explanation.hindi}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => playSummaryAudio('en')}
                          className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-bold text-neutral-900 hover:bg-neutral-100"
                        >
                          <Volume2 className="h-3.5 w-3.5" /> Listen (English)
                        </button>
                        <button
                          type="button"
                          onClick={() => playSummaryAudio('hi')}
                          className="font-hindi inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-bold text-neutral-900 hover:bg-neutral-100"
                        >
                          <Volume2 className="h-3.5 w-3.5" /> सुनें (हिंदी)
                        </button>
                      </div>

                      {/* Regulatory Standard + Ratkowsky / ComBase Microbiology + Live AWS Receipt */}
                      <div className="border-t border-neutral-200 pt-3 text-xs text-neutral-700 space-y-1">
                        <div>
                          <strong>Standard:</strong> {result.assessment.regulatoryStandard} · Rate:{' '}
                          <strong>{result.assessment.temperatureMultiplier.toFixed(1)}×</strong> · Depth lag:{' '}
                          <strong>+{result.assessment.depthPenaltyMinutes} min</strong> · Effective exposure:{' '}
                          <strong>
                            {result.assessment.effectiveExposureMinutes} / {result.assessment.maxSafeMinutes} min
                          </strong>
                        </div>
                        <div>
                          <strong>Microbiology ({result.assessment.ratkowsky.model}):</strong>{' '}
                          {result.assessment.ratkowsky.doublingTimeHours !== null
                            ? `Doubling time ~${result.assessment.ratkowsky.doublingTimeHours} hrs · Est. ${result.assessment.ratkowsky.estimatedGenerations} generations (+${result.assessment.ratkowsky.log10Growth} log10)`
                            : 'No active Bacillus cereus growth at this temperature (outside 4°C–50°C growth band).'}
                        </div>
                        {result.awsReceipt && (
                          <div
                            className={`mt-2 rounded-xl border p-3 text-[11px] space-y-1 ${
                              result.awsReceipt.mode === 'LIVE_AWS'
                                ? 'border-[#14532d]/30 bg-white text-[#14532d]'
                                : 'border-neutral-200 bg-[#f7f6f2] text-neutral-600'
                            }`}
                          >
                            <div className="text-xs font-extrabold tracking-wide">
                              {result.awsReceipt.mode === 'LIVE_AWS'
                                ? 'LIVE AWS EXECUTION RECEIPT'
                                : 'LOCAL DETERMINISTIC REPLAY · AWS API NOT CONFIGURED'}
                            </div>
                            <div className="font-mono">
                              Region {result.awsReceipt.region || 'ap-southeast-1'} · Latency{' '}
                              {result.awsReceipt.latencyMs ?? 1} ms · Fact-check{' '}
                              {result.awsReceipt.factCheckPassed ? 'PASSED' : 'TEMPLATE_GUARD'}
                            </div>
                            <div className="font-mono">
                              Bedrock: {result.awsReceipt.bedrockSource || 'TEMPLATE_FALLBACK'} · Polly EN:{' '}
                              {result.awsReceipt.pollyEnSource || 'BROWSER_SPEECH_FALLBACK'} · Polly HI:{' '}
                              {result.awsReceipt.pollyHiSource || 'BROWSER_SPEECH_FALLBACK'}
                            </div>
                            {result.awsReceipt.executionArn && (
                              <div className="font-mono break-all">
                                Step Functions execution: {result.awsReceipt.executionArn}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Policy Action Receipt — Always Shows Remaining Safe Minutes & Timeout */}
                    {policyCheck && (
                      <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold text-white ${
                              policyCheck.allowed ? 'bg-[#14532d]' : 'bg-[#7f1d1d]'
                            }`}
                          >
                            <ShieldAlert className="h-3.5 w-3.5" />
                            {policyCheck.actionLabel}: {policyCheck.allowed ? 'ALLOWED' : 'BLOCKED (DENY)'}
                          </span>
                          <span className="text-xs font-bold text-neutral-700">
                            Safe left: <strong>{policyCheck.remainingSafeMinutes} min</strong> · Timeout:{' '}
                            <strong>{formatTimeout(policyCheck.remainingSafeMinutes)}</strong>
                          </span>
                        </div>
                        <p className={`text-sm font-semibold ${policyCheck.allowed ? 'text-[#14532d]' : 'text-[#7f1d1d]'}`}>
                          {policyCheck.reason}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {policyCheck.policies.map((p) => (
                            <span
                              key={p}
                              className="rounded-full border border-neutral-300 bg-[#f7f6f2] px-2.5 py-0.5 text-xs font-semibold text-neutral-800"
                            >
                              Rule: {p}
                            </span>
                          ))}
                        </div>
                        {policyReceipt && (
                          <div className="rounded-xl border border-neutral-200 bg-[#f7f6f2] p-2.5 font-mono text-[11px] text-neutral-600">
                            Cedar decision:{' '}
                            <strong className="text-neutral-950">{policyReceipt.decision || 'DENY'}</strong>
                            {' · '}Source: {policyReceipt.source || 'LOCAL_CEDAR_PARITY'}
                            {policyReceipt.region ? ` (${policyReceipt.region})` : ''}
                            {typeof policyReceipt.latencyMs === 'number' ? ` · ${policyReceipt.latencyMs} ms` : ''}
                            {typeof policyReceipt.sfnTaskSuccessSent === 'boolean'
                              ? ` · Step Functions SendTaskSuccess: ${policyReceipt.sfnTaskSuccessSent ? 'YES' : 'NO'}`
                              : ''}
                          </div>
                        )}
                      </div>
                    )}

                    {timeoutMsg && !policyCheck && (
                      <div className="rounded-2xl border border-neutral-200 bg-white p-4">
                        <div className="text-sm font-extrabold text-[#14532d]">Automatic Expiry Safeguard Triggered</div>
                        <p className="mt-1 text-sm text-neutral-700">{timeoutMsg}</p>
                      </div>
                    )}
                  </>
                ) : null}
              </div>
            </div>

            {/* Plain-Language Guide to All 4 Safety Policies */}
            <div className="border-t border-neutral-200 pt-6 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h4 className="text-lg font-extrabold text-neutral-950">
                    How Our 4 Automatic Safety Rules Protect People
                  </h4>
                  <p className="text-xs text-neutral-600">
                    Every donation, pickup claim, and reheat action is checked against these four hard rules before anything is approved.
                  </p>
                </div>
                {result && (
                  <span className="text-xs font-semibold text-neutral-600">
                    Current batch timeout: <strong>{formatTimeout(result.assessment.remainingSafeMinutes)}</strong>
                  </span>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {POLICY_EXPLANATIONS.map((pol) => {
                  const isTriggered = triggeredPolicyIds.has(pol.id);
                  return (
                    <div
                      key={pol.id}
                      className="rounded-2xl border border-neutral-200 bg-[#f7f6f2] p-4 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-extrabold text-neutral-950">{pol.title}</span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold text-white ${
                            isTriggered ? 'bg-[#7f1d1d]' : 'bg-[#14532d]'
                          }`}
                        >
                          {isTriggered ? 'ACTIVE BLOCK' : 'CLEAR'}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-neutral-700">{pol.plain}</p>
                      <div className="text-[11px] font-mono text-neutral-500">{pol.id}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-4">
              <div>
                <h3 className="text-2xl font-extrabold tracking-tight text-neutral-950">
                  Circular Winter Wear, Weather Picks &amp; Fog-Synced Hotel Pickup
                </h3>
                <p className="mt-1 text-sm text-neutral-600">
                  Rent arrival-weather gear, return at your hotel for a flat ₹30–₹40 fee, and auto-shift slots during highway fog.
                </p>
              </div>
              {circularSnap && (
                <div className="flex flex-wrap gap-2">
                  <SourceBadge source={circularSnap.dataSource} label={circularSnap.cityName} />
                  <SourceBadge source={circularSnap.corridorSource} label="NH-27 Visibility" />
                </div>
              )}
            </div>

            <div className="grid gap-5 lg:grid-cols-3">
              <div className="rounded-2xl border border-neutral-200 bg-[#f7f6f2] p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <Recycle className="h-4 w-4 text-[#14532d]" />
                  Cycle 0 → 1 → 2+ Step-Down
                </div>
                <div className="flex gap-1.5">
                  {([0, 1, 2] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setSelectedCycle(c)}
                      className={`flex-1 rounded-full border px-2 py-1.5 text-xs font-bold ${
                        selectedCycle === c ? 'bg-neutral-950 text-white border-neutral-950' : 'bg-white text-neutral-800'
                      }`}
                    >
                      Cycle {c === 2 ? '2+' : c}
                    </button>
                  ))}
                </div>
                <div className="rounded-xl bg-white p-4 border border-neutral-200">
                  <div className="text-xs font-semibold text-neutral-500">{cyclePricing[selectedCycle].label}</div>
                  <div className="mt-1 text-2xl font-black text-neutral-950">
                    ₹{cyclePricing[selectedCycle].rentInr} <span className="text-xs font-normal text-neutral-500">/ trip</span>
                  </div>
                  <p className="mt-1 text-xs text-neutral-600">{cyclePricing[selectedCycle].note}</p>
                </div>
                <Link href="/circular" className="inline-flex items-center gap-1 text-xs font-bold text-neutral-950 underline">
                  Open Circular Studio <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="rounded-2xl border border-neutral-200 bg-[#f7f6f2] p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <Compass className="h-4 w-4 text-neutral-900" />
                  Arrival-Day Weather Picks
                </div>
                <div className="rounded-xl bg-white p-4 border border-neutral-200 space-y-2">
                  <div className="text-sm font-bold">
                    {circularSnap ? `${circularSnap.cityName}: ${circularSnap.minTempC}°C to ${circularSnap.maxTempC}°C` : 'Loading forecast...'}
                  </div>
                  <ul className="text-xs space-y-1 text-neutral-700 list-disc pl-4">
                    <li>FeatherLite 800-Fill Parka (390g, magnetic zip)</li>
                    <li>Bata Snow Trek Anti-Slip Boots</li>
                    <li>Warming Turmeric-Ginger Joint Kit</li>
                  </ul>
                </div>
                <Link href="/concierge" className="inline-flex items-center gap-1 text-xs font-bold text-neutral-950 underline">
                  Open Packing Guide <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="rounded-2xl border border-neutral-200 bg-[#f7f6f2] p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <CloudFog className="h-4 w-4 text-sky-800" />
                  Fog-Synced Hotel Pickup
                </div>
                <div className="rounded-xl bg-white p-4 border border-neutral-200 space-y-2">
                  <div className="text-sm font-bold">{circularSnap?.corridorName ?? 'NH-27 Winter Corridor'}</div>
                  <div className="text-xs text-neutral-600">
                    Visibility: <strong>{circularSnap?.corridorVis ?? 32}m</strong>
                  </div>
                  <div className="text-xs text-neutral-900">
                    Pickup Slot: <strong>{pickupShifted ? '10:45 AM (+45 min Fog Shift)' : '10:00 AM (Scheduled)'}</strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPickupShifted(true)}
                    className="mt-1 w-full rounded-full bg-neutral-950 px-3 py-2 text-xs font-bold text-white hover:bg-neutral-800"
                  >
                    {pickupShifted ? 'Hotel Pickup Shifted ✓' : 'Auto-Shift Pickup (+45 min Fog)'}
                  </button>
                </div>
                <Link href="/fog-mode" className="inline-flex items-center gap-1 text-xs font-bold text-neutral-950 underline">
                  Open Highway Fog Radar <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Create a Winter Trip Section -> Syncs to Personal Space */}
      <section className="rounded-3xl border border-neutral-200 bg-white p-6 sm:p-8 shadow-sm space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-[#f7f6f2] px-3 py-1 text-xs font-semibold text-neutral-700">
              <MapPin className="h-3.5 w-3.5 text-neutral-900" />
              Personal Trip Planner
            </span>
            <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-neutral-950 sm:text-4xl">
              Create Your Winter Trip
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-neutral-600">
              Set your destination city, arrival date, and departure date. Your trip appears in <strong>My Space</strong> so you can rent or buy winter gear for it, track deliveries live, chat with your rider, and review items after your trip ends.
            </p>
          </div>
          <Link
            href="/personal"
            className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-4 py-2 text-xs font-bold text-neutral-900 hover:bg-neutral-100"
          >
            Open My Space <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <form
          onSubmit={handleCreateTrip}
          className="grid gap-3 rounded-2xl border border-neutral-200 bg-[#f7f6f2] p-4 sm:grid-cols-2 lg:grid-cols-5 items-end"
        >
          <label className="text-xs font-bold text-neutral-600">
            Destination City
            <select
              value={tripCity}
              onChange={(e) => setTripCity(e.target.value as 'MANALI' | 'GORAKHPUR' | 'NEW_DELHI' | 'SHIMLA')}
              className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm font-semibold text-neutral-950"
            >
              <option value="MANALI">Manali</option>
              <option value="GORAKHPUR">Gorakhpur</option>
              <option value="NEW_DELHI">New Delhi</option>
              <option value="SHIMLA">Shimla</option>
            </select>
          </label>

          <label className="text-xs font-bold text-neutral-600">
            Arrival Date
            <input
              type="date"
              value={tripArrival}
              onChange={(e) => setTripArrival(e.target.value)}
              required
              className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm font-semibold text-neutral-950"
            />
          </label>

          <label className="text-xs font-bold text-neutral-600">
            Departure Date
            <input
              type="date"
              value={tripDeparture}
              onChange={(e) => setTripDeparture(e.target.value)}
              required
              className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm font-semibold text-neutral-950"
            />
          </label>

          <label className="text-xs font-bold text-neutral-600">
            Trip Name (Optional)
            <input
              value={tripName}
              onChange={(e) => setTripName(e.target.value)}
              placeholder="e.g. Manali New Year Trip"
              className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm font-semibold text-neutral-950"
            />
          </label>

          <button
            type="submit"
            disabled={creatingTrip}
            className="rounded-full bg-neutral-950 px-5 py-2.5 text-xs font-bold text-white hover:bg-neutral-800 disabled:opacity-60"
          >
            {creatingTrip ? 'Saving Trip...' : 'Create Trip'}
          </button>
        </form>

        {createdTripMsg && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-4">
            <span className="inline-flex items-center gap-2 text-sm font-bold text-[#14532d]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {createdTripMsg}
            </span>
            <div className="flex gap-2">
              <Link
                href={`/catalog?city=${encodeURIComponent(tripCity)}`}
                className="rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-bold text-neutral-900 hover:bg-neutral-100"
              >
                Rent / Buy Gear for Trip
              </Link>
              <Link
                href="/personal"
                className="inline-flex items-center gap-1 rounded-full bg-[#14532d] px-3.5 py-1.5 text-xs font-bold text-white"
              >
                View in My Space <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* Editorial "Winter Destinations" 3-Column Card Grid */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-3xl font-extrabold tracking-tight text-neutral-950 sm:text-4xl">
            Winter Destinations
          </h2>
          <div className="flex flex-wrap gap-2">
            <Link href="/catalog" className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-4 py-1.5 text-xs font-semibold text-neutral-800 hover:bg-neutral-100">
              <ShoppingBag className="h-3.5 w-3.5" /> Browse Catalog
            </Link>
            <Link href="/family" className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-4 py-1.5 text-xs font-semibold text-neutral-800 hover:bg-neutral-100">
              <Users className="h-3.5 w-3.5" /> Family Groups
            </Link>
            <Link href="/fog-mode" className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-4 py-1.5 text-xs font-semibold text-neutral-800 hover:bg-neutral-100">
              <AlertTriangle className="h-3.5 w-3.5" /> Highway Advisories
            </Link>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {DESTINATIONS.map((dest) => (
            <Link
              key={dest.city}
              href={dest.href}
              className="group overflow-hidden rounded-3xl border border-neutral-200 bg-white shadow-sm transition hover:border-neutral-400 hover:shadow-md"
            >
              <div
                className="h-52 w-full bg-slate-800 bg-cover bg-center transition duration-500 group-hover:scale-[1.03]"
                style={{
                  backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.45) 100%), url("${dest.img}")`,
                }}
              >
                <div className="flex h-full items-start justify-between p-4">
                  <span className="rounded-full bg-white/90 px-3 py-1 text-xs font-bold text-neutral-900">
                    {dest.tag}
                  </span>
                  <span className="rounded-full bg-black/60 px-2.5 py-1 text-xs font-bold text-white backdrop-blur-xs">
                    {dest.temp}
                  </span>
                </div>
              </div>
              <div className="p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-bold text-neutral-950">{dest.city}</h3>
                  <ArrowUpRight className="h-4 w-4 text-neutral-700 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </div>
                <p className="mt-1.5 text-sm text-neutral-600">{dest.desc}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
