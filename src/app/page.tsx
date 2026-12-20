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
    <span className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs font-semibold tracking-wide text-black">
      <span className={source === 'LIVE' ? 'live-dot' : 'h-2 w-2 rounded-full bg-neutral-400'} />
      {label ? `${label} · ` : ''}
      {source === 'LIVE' ? 'Live' : 'Archive'}
    </span>
  );
}

function formatTimeout(minutes: number): string {
  if (minutes <= 0) return 'Window expired';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const secs = minutes * 60;
  const hm = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  return `${hm} (${secs.toLocaleString()}s)`;
}

/**
 * Pure monochrome black-and-white verdict hierarchy:
 *  - Safe to Share  -> Solid black pill, white text, CheckCircle2
 *  - Reheat Only    -> Outlined high-contrast pill, Flame
 *  - Do Not Serve   -> Solid dark charcoal pill, XCircle
 */
const VERDICT_META = {
  DONATE_TIER_A: {
    label: 'Safe to Share',
    pillCls: 'bg-neutral-950 text-white',
    textCls: 'text-black',
    borderLeftCls: 'border-l-4 border-black',
    icon: CheckCircle2,
  },
  REHEAT_ONLY: {
    label: 'Reheat Thoroughly Before Serving',
    pillCls: 'border border-neutral-200 bg-white text-black',
    textCls: 'text-neutral-900',
    borderLeftCls: 'border-l-4 border-neutral-500',
    icon: Flame,
  },
  COMPOST_ONLY: {
    label: 'Do Not Serve · Compost Only',
    pillCls: 'bg-neutral-900 text-white',
    textCls: 'text-black',
    borderLeftCls: 'border-l-4 border-neutral-900',
    icon: XCircle,
  },
};

const POLICY_EXPLANATIONS = [
  {
    id: 'forbid-donate-expired-batch',
    title: 'Expired safety window',
    plain: 'Blocks sharing once leftover food crosses its safe holding time.',
  },
  {
    id: 'forbid-reheat-risky-rice',
    title: 'High-risk cooked rice',
    plain: 'Blocks reheating cooked rice that sat warm too long, since heat cannot remove toxins.',
  },
  {
    id: 'forbid-borderline-to-vulnerable-shelter',
    title: 'Extra margin for elders & children',
    plain: 'Applies a stricter safety buffer before routing meals to elder care or children homes.',
  },
  {
    id: 'forbid-claim-without-valid-eta',
    title: 'Verified pickup time',
    plain: 'Ensures the kitchen or NGO pickup arrives before the safe window closes.',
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
    tag: 'Snow & Fog',
    temp: '-4°C to 5°C',
    href: '/concierge',
    desc: 'Warm clothes and grippy boots for the snow.',
    img: 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?auto=format&fit=crop&w=900&q=80',
  },
  {
    city: 'Gorakhpur & NH-27',
    tag: 'Wedding Season',
    temp: '6°C to 18°C',
    href: '/fog-mode',
    desc: 'Keep wedding food safe. Get help in fog.',
    img: 'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?auto=format&fit=crop&w=900&q=80',
  },
  {
    city: 'New Delhi & Yamuna Exp.',
    tag: 'City Winter',
    temp: '5°C to 17°C',
    href: '/circular',
    desc: 'Warm coats you can wear and pass on.',
    img: 'https://images.unsplash.com/photo-1454496522488-7a8e488e8606?auto=format&fit=crop&w=900&q=80',
  },
];

function simpleVerdictText(v: 'DONATE_TIER_A' | 'REHEAT_ONLY' | 'COMPOST_ONLY'): string {
  if (v === 'DONATE_TIER_A') return 'Still good. Share it with someone who needs it.';
  if (v === 'REHEAT_ONLY') return 'Eat it after heating. Do not share it.';
  return 'Not safe to eat. Put it in compost.';
}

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

  function playSummaryAudio() {
    speakAlert(simpleVerdictText(result?.assessment.verdict ?? 'DONATE_TIER_A'), true);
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
          'Trip saved. Find it in My Space.',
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
            ? 'We are watching this food for 10 seconds. If no one picks it up, it goes to compost.'
            : 'We are watching this food for 10 seconds.',
          statusSource: receipt?.mode || 'LOCAL_FALLBACK',
        });
      }
    } finally {
      setLoading(false);
    }
  }

  async function refreshLiveTimeoutStatus() {
    if (!liveTimeout) return;
    setLiveTimeout((prev) => (prev ? { ...prev, phase: 'CHECKING', statusLabel: 'Checking the food...' } : prev));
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
        actionLabel: 'timeout',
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
    { cycle: 2, label: 'Third+ Trip (Quality Floor Cap)', rentInr: 470, note: 'Never worn out. Always checked.' },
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
      {/* Editorial Monochrome Hero + Overlapping White Control Bar */}
      <section className="relative animate-fade-up">
        <div
          className="relative overflow-hidden rounded-[2rem] bg-neutral-950 text-white shadow-xl"
          style={{
            backgroundImage: `linear-gradient(180deg, rgba(10,10,10,0.58) 0%, rgba(10,10,10,0.46) 55%, rgba(10,10,10,0.82) 100%), url("${HERO_IMAGE}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            filter: 'grayscale(100%)',
          }}
        >
          <div className="px-6 pt-12 pb-24 sm:px-12 sm:pt-16 sm:pb-28">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-black/60 px-3.5 py-1 text-xs font-semibold backdrop-blur-md">
                <MapPin className="h-3.5 w-3.5" />
                Gorakhpur · New Delhi · Manali · Instant Access
              </span>
              {result && <SourceBadge source={result.weather.dataSource} label={result.weather.cityName} />}
            </div>

            <div className="mt-10 max-w-3xl space-y-4">
              <div className="text-xs font-semibold uppercase tracking-[0.24em] text-neutral-300">
                North India Winter Travel &amp; Food Safety Companion
              </div>
              <h1 className="font-display text-4xl font-bold tracking-tight sm:text-6xl lg:text-7xl leading-[1.02]">
                Vastra-Bhoj-Guard
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-neutral-200 sm:text-lg">
                Know whether wedding and travel leftovers are still safe to share, rent sanitized winter wear with hotel pickup, and stay protected in dense highway fog.
              </p>
            </div>
          </div>
        </div>

        {/* Floating White Search / Scenario Bar overlapping hero bottom edge */}
        <div className="relative z-10 mx-auto -mt-12 max-w-5xl rounded-2xl border border-neutral-200 bg-white p-3 shadow-xl sm:p-4">
          <div className="grid items-center gap-3 md:grid-cols-4">
            <label className="block border-b md:border-b-0 md:border-r border-neutral-200 px-3 py-1">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Destination</span>
              <select
                value={cityId}
                onChange={(e) => setCityId(e.target.value as 'GORAKHPUR' | 'NEW_DELHI' | 'MANALI')}
                className="mt-0.5 w-full bg-transparent text-sm font-bold text-black focus:outline-none"
              >
                <option value="GORAKHPUR">Gorakhpur</option>
                <option value="NEW_DELHI">New Delhi</option>
                <option value="MANALI">Manali</option>
              </select>
            </label>

            <label className="block border-b md:border-b-0 md:border-r border-neutral-200 px-3 py-1">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Scenario</span>
              <select
                value={activeScenario}
                onChange={(e) => selectScenario(e.target.value as ScenarioId)}
                className="mt-0.5 w-full bg-transparent text-sm font-bold text-black focus:outline-none"
              >
                <option value="paneer">Wedding Leftover Food</option>
                <option value="rice">Cooked Rice Safety</option>
                <option value="circular">Winter Wear &amp; Fog</option>
              </select>
            </label>

            <label className="block border-b md:border-b-0 md:border-r border-neutral-200 px-3 py-1">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Recipient</span>
              <select
                value={recipientType}
                onChange={(e) => setRecipientType(e.target.value as 'COMMUNITY_KITCHEN' | 'ELDER_HOME' | 'ORPHANAGE')}
                className="mt-0.5 w-full bg-transparent text-sm font-bold text-black focus:outline-none"
              >
                <option value="COMMUNITY_KITCHEN">Community Kitchen</option>
                <option value="ELDER_HOME">Elder Care Home</option>
                <option value="ORPHANAGE">Children&apos;s Home</option>
              </select>
            </label>

            <div className="px-1">
              <button
                type="button"
                onClick={() => {
                  const el = document.getElementById('interactive-studio');
                  el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className="w-full rounded-xl bg-black px-5 py-3 text-sm font-bold text-white transition hover:opacity-80"
              >
                Check Now
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Editorial Bento Section — "Stay Safe. Stay Warm." */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-4xl font-extrabold tracking-tight text-black sm:text-5xl">
            Stay Safe. Stay Warm.
          </h2>
          <p className="max-w-md text-sm text-black/70">
            Choose a card. We will tell you what to do.
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-12">
          <button
            type="button"
            onClick={() => selectScenario('paneer')}
            className={`group relative flex flex-col overflow-hidden rounded-3xl border bg-white text-left shadow-sm transition lg:col-span-7 ${
              activeScenario === 'paneer'
                ? 'border-neutral-950 ring-2 ring-black'
                : 'border-black hover:border-black'
            }`}
          >
            <div
              className="h-64 sm:h-80 w-full bg-black bg-cover bg-center transition duration-500 group-hover:scale-[1.02]"
              style={{
                backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.12) 0%, rgba(0,0,0,0.45) 100%), url("${BENTO_LEFT_IMAGE}")`,
              }}
            >
              <div className="flex h-full flex-col justify-between p-5 text-white">
                <span className="w-fit rounded-full bg-black/55 px-3 py-1 text-xs font-bold backdrop-blur-sm">
                  Food
                </span>
                <span className="text-xs font-semibold opacity-90">
                  Move the slider. See what to do.
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between bg-white px-6 py-4">
              <div>
                <div className="text-lg font-bold text-black">Wedding Food</div>
                <div className="text-xs text-black/70">Simple, clear food guidance</div>
              </div>
              <ArrowUpRight className="h-5 w-5 text-black" />
            </div>
          </button>

          <div className="grid gap-5 lg:col-span-5">
            <button
              type="button"
              onClick={() => selectScenario('rice')}
              className={`group flex flex-col overflow-hidden rounded-3xl border bg-white text-left shadow-sm transition ${
                activeScenario === 'rice'
                  ? 'border-neutral-950 ring-2 ring-black'
                  : 'border-black hover:border-black'
              }`}
            >
              <div
                className="h-36 w-full bg-black bg-cover bg-center transition duration-500 group-hover:scale-[1.02]"
                style={{
                  backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.5) 100%), url("${BENTO_TOP_RIGHT_IMAGE}")`,
                }}
              >
                <div className="p-4">
                  <span className="rounded-full bg-black/55 px-3 py-1 text-xs font-bold text-white backdrop-blur-sm">
                    Rice
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between bg-white px-5 py-3.5">
                <div>
                  <div className="text-base font-bold text-black">Rice</div>
                  <div className="text-xs text-black/70">Know when rice is no longer safe</div>
                </div>
                <ArrowUpRight className="h-5 w-5 text-black" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => selectScenario('circular')}
              className={`group flex flex-col overflow-hidden rounded-3xl border bg-white text-left shadow-sm transition ${
                activeScenario === 'circular'
                  ? 'border-neutral-950 ring-2 ring-black'
                  : 'border-black hover:border-black'
              }`}
            >
              <div
                className="h-36 w-full bg-black bg-cover bg-center transition duration-500 group-hover:scale-[1.02]"
                style={{
                  backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.5) 100%), url("${BENTO_BOTTOM_RIGHT_IMAGE}")`,
                }}
              >
                <div className="p-4">
                  <span className="rounded-full bg-black/55 px-3 py-1 text-xs font-bold text-white backdrop-blur-sm">
                    Clothes
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between bg-white px-5 py-3.5">
                <div>
                  <div className="text-base font-bold text-black">Wear &amp; Pass On</div>
                  <div className="text-xs text-black/70">Wear it. Share it. Stay on time.</div>
                </div>
                <ArrowUpRight className="h-5 w-5 text-black" />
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
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black pb-4">
              <div>
                <h3 className="text-2xl font-extrabold tracking-tight text-black">
                  {foodClass === 'COOKED_RICE'
                    ? 'Rice'
                    : foodClass === 'DRY_MITHAI'
                      ? 'Sweet Food'
                      : 'Wedding Food'}
                </h3>
                <p className="mt-1 text-sm text-black/70">
                  We look at the time out, the weather and the container. Then we tell you what to do.
                </p>
              </div>
              {result && (
                <div className="flex flex-wrap items-center gap-2">
                  <SourceBadge
                    source={activeArchiveId ? 'REPLAY' : result.weather.dataSource}
                    label={activeArchiveId ? 'Historical Archive' : 'Live Weather'}
                  />
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-black">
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
                <span className="font-bold uppercase tracking-wider text-black/60">
                  Try a Past Winter Night
                </span>
                {activeArchiveId && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveArchiveId(null);
                      setArchiveOverrideTempC(null);
                    }}
                    className="font-bold text-black underline"
                  >
                    Back to Today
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
                          ? 'border-neutral-950 bg-black text-white'
                          : 'border-black bg-white text-black hover:border-black hover:bg-white'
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
              <div className="space-y-5 rounded-2xl border border-neutral-200 bg-white p-5">
                {/* Food Type Selector */}
                <div>
                  <span className="block text-xs font-bold uppercase tracking-wider text-black/70">
                    Food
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
                            ? 'border-neutral-950 bg-black text-white'
                            : 'border-black bg-white text-black hover:bg-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Container Depth Selector (FDA §3-501.15) */}
                <div>
                  <span className="block text-xs font-bold uppercase tracking-wider text-black/70">
                    Container
                  </span>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'SHALLOW', label: 'Shallow', sub: 'Small dish' },
                        { id: 'MEDIUM', label: 'Medium', sub: 'Medium dish' },
                        { id: 'DEEP', label: 'Deep', sub: 'Big pot' },
                      ] as const
                    ).map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setContainerDepth(d.id)}
                        className={`rounded-xl border px-2.5 py-2 text-left transition ${
                          containerDepth === d.id
                            ? 'border-neutral-950 bg-black text-white'
                            : 'border-black bg-white text-black hover:bg-white'
                        }`}
                      >
                        <div className="text-xs font-bold">{d.label}</div>
                        <div className={`text-[11px] ${containerDepth === d.id ? 'text-white/70' : 'text-black/60'}`}>
                          {d.sub}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Hours Unrefrigerated Slider */}
                <div>
                  <div className="flex items-center justify-between text-sm font-bold">
                    <span>Hours Out</span>
                    <span className="rounded-full bg-black px-3 py-0.5 text-xs text-white">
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
                    className="mt-2.5 w-full accent-black"
                  />
                  <div className="mt-1.5 flex justify-between text-xs text-black/70">
                    <button type="button" onClick={() => setHoursOut(1.5)} className="underline font-semibold text-black">
                      Still good
                    </button>
                    <button type="button" onClick={() => setHoursOut(2.5)} className="underline font-semibold text-neutral-800">
                      Hurry
                    </button>
                    <button type="button" onClick={() => setHoursOut(4.5)} className="underline font-semibold text-black">
                      Too late
                    </button>
                  </div>
                </div>

                {/* Pickup ETA Slider */}
                <div>
                  <div className="flex items-center justify-between text-sm font-bold">
                    <span>Pickup Time</span>
                    <span>{pickupEta} min</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={150}
                    step={5}
                    value={pickupEta}
                    onChange={(e) => setPickupEta(Number(e.target.value))}
                    className="mt-2 w-full accent-black"
                  />
                </div>

                {/* Action Buttons */}
                <div className="space-y-2 pt-1">
                  <div className="text-xs font-bold uppercase tracking-wider text-black/70">
                    Check What To Do
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => testSafetyPolicy('donate', 'Donate Anyway')}
                      className="rounded-full bg-black px-4 py-2 text-xs font-bold text-white hover:opacity-80"
                    >
                      Try to Share
                    </button>
                    <button
                      type="button"
                      onClick={() => testSafetyPolicy('claim', 'Try to Pick Up')}
                      className="rounded-full border border-neutral-950 bg-white px-4 py-2 text-xs font-bold text-black hover:bg-white"
                    >
                      Try to Pick Up
                    </button>
                    <button
                      type="button"
                      onClick={() => testSafetyPolicy('reheat', 'Try to Reheat')}
                      className="rounded-full bg-neutral-900 px-4 py-2 text-xs font-bold text-white hover:opacity-80"
                    >
                      Try to Reheat
                    </button>
                    <button
                      type="button"
                      onClick={simulateCountdownTimeout}
                      className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-4 py-2 text-xs font-bold text-black hover:bg-white"
                    >
                      <Leaf className="h-3.5 w-3.5 text-black" />
                      Let Time Run Out
                    </button>
                    <button
                      type="button"
                      onClick={() => void armLiveTimeoutDemo()}
                      className="inline-flex items-center gap-1.5 rounded-full bg-neutral-950 px-4 py-2 text-xs font-bold text-white hover:opacity-90"
                    >
                      <Timer className="h-3.5 w-3.5" />
                      Watch What Happens
                    </button>
                  </div>

                  {liveTimeout && (
                    <div className="rounded-xl border border-neutral-200 bg-white p-3.5 text-xs space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-extrabold text-black">
                          Live Timeout Walkthrough · {liveTimeout.batchId}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold text-white ${
                            liveTimeout.phase === 'COMPOST_BIOGAS'
                              ? 'bg-neutral-900'
                              : liveTimeout.phase === 'CLAIMED'
                                ? 'bg-neutral-950'
                                : liveTimeout.phase === 'ARMED' || liveTimeout.phase === 'OPEN'
                                  ? 'bg-neutral-800'
                                  : 'bg-neutral-600'
                          }`}
                        >
                          {liveTimeout.phase.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="text-black">{liveTimeout.statusLabel}</p>
                      <div className="font-mono text-[11px] text-black/60">
                        Status: {liveTimeout.statusSource}
                        {liveTimeout.executionArn
                          ? ` · ${''}`
                          : ''}
                      </div>
                      <button
                        type="button"
                        onClick={() => void refreshLiveTimeoutStatus()}
                        disabled={liveTimeout.phase === 'CHECKING'}
                        className="rounded-full border border-neutral-200 bg-white px-3.5 py-1.5 text-xs font-bold text-black hover:bg-white disabled:opacity-60"
                      >
                        {liveTimeout.phase === 'CHECKING' ? 'Checking...' : 'Check Again'}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Clean White Verdict Card with Dark Text Highlights Only */}
              <div className="space-y-4">
                {loading && !result ? (
                  <div className="rounded-2xl border border-neutral-200 bg-white p-6 text-sm text-black/60">
                    Checking the weather and your food...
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
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs font-extrabold text-black">
                          <Clock className="h-3.5 w-3.5" />
                          {result.assessment.remainingSafeMinutes} min safe left
                        </span>
                      </div>

                      {/* Prominent Time Left + If No One Picks Up Strip */}
                      <div className="grid grid-cols-2 gap-3 rounded-xl border border-neutral-200 bg-white p-3 text-xs">
                        <div>
                          <div className="text-black/60 font-semibold">Time Left</div>
                          <div className={`mt-0.5 text-lg font-black ${verdictInfo.textCls}`}>
                            {result.assessment.remainingSafeMinutes} min
                          </div>
                        </div>
                        <div>
                          <div className="text-black/60 font-semibold flex items-center gap-1">
                            <Timer className="h-3.5 w-3.5" /> If No One Picks Up
                          </div>
                          <div className="mt-0.5 text-sm font-extrabold text-black">
                            {formatTimeout(result.assessment.remainingSafeMinutes)}
                          </div>
                        </div>
                      </div>

                      {/* English & Hindi Descriptions — Dark Green / Dark Orange / Dark Red text & left bar on white */}
                      <div className={`pl-3.5 py-1 ${verdictInfo.borderLeftCls}`}>
                        <p className="text-sm font-bold text-black">
                          {simpleVerdictText(result.assessment.verdict)}
                        </p>
                      </div>


                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => playSummaryAudio()}
                          className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3.5 py-1.5 text-xs font-bold text-black hover:bg-white"
                        >
                          <Volume2 className="h-3.5 w-3.5" /> Listen
                        </button>
                      </div>

                      <p className="text-xs text-black/70">Checked just for you.</p>
                    {/* Policy Action Receipt — Always Shows Time Left & Timeout */}
                    {policyCheck && (
                      <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold text-white ${
                              policyCheck.allowed ? 'bg-neutral-950' : 'bg-neutral-900'
                            }`}
                          >
                            <ShieldAlert className="h-3.5 w-3.5" />
                            {policyCheck.actionLabel}: {policyCheck.allowed ? 'YES' : 'NO'}
                          </span>
                          <span className="text-xs font-bold text-black">
                            Time left: <strong>{policyCheck.remainingSafeMinutes} min</strong>
                          </span>
                        </div>
                        <p className={`text-sm font-semibold ${policyCheck.allowed ? 'text-black' : 'text-black'}`}>
                          {policyCheck.allowed ? 'You can go ahead.' : 'Please do not do this.'}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {policyCheck.policies.map((p) => (
                            <span
                              key={p}
                              className="rounded-full border border-neutral-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-black"
                            >
                              Safety
                            </span>
                          ))}
                        </div>
                        {policyReceipt && <p className="text-xs text-black/70">Checked for safety.</p>}
                      </div>
                    )}

                    {timeoutMsg && !policyCheck && (
                      <div className="rounded-2xl border border-neutral-200 bg-white p-4">
                        <div className="text-sm font-extrabold text-black">Time Is Up</div>
                        <p className="mt-1 text-sm text-black">{timeoutMsg}</p>
                      </div>
                    )}
                      </div>
                  </>
                ) : null}
              </div>
            </div>

            {/* Plain-Language Guide to All 4 Safety Policies */}
            <div className="border-t border-black pt-6 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h4 className="text-lg font-extrabold text-black">
                    How We Keep You Safe
                  </h4>
                  <p className="text-xs text-black/70">
                    Four simple checks keep everyone safe.
                  </p>
                </div>
                {result && (
                  <span className="text-xs font-semibold text-black/70">
                    Time left: <strong>{formatTimeout(result.assessment.remainingSafeMinutes)}</strong>
                  </span>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {POLICY_EXPLANATIONS.map((pol) => {
                  const isTriggered = triggeredPolicyIds.has(pol.id);
                  return (
                    <div
                      key={pol.id}
                      className="rounded-2xl border border-neutral-200 bg-white p-4 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-extrabold text-black">{pol.title}</span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold text-white ${
                            isTriggered ? 'bg-neutral-900' : 'bg-neutral-950'
                          }`}
                        >
                          {isTriggered ? 'STOP' : 'OK'}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-black">{pol.plain}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black pb-4">
              <div>
                <h3 className="text-2xl font-extrabold tracking-tight text-black">
                  Wear &amp; Pass On
                </h3>
                <p className="mt-1 text-sm text-black/70">
                  Rent warm clothes. Return them at your hotel. We move your time if fog comes.
                </p>
              </div>
              {circularSnap && (
                <div className="flex flex-wrap gap-2">
                  <SourceBadge source={circularSnap.dataSource} label={circularSnap.cityName} />
                  <SourceBadge source={circularSnap.corridorSource} label="Fog" />
                </div>
              )}
            </div>

            <div className="grid gap-5 lg:grid-cols-3">
              <div className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <Recycle className="h-4 w-4 text-black" />
                  Wear It Again
                </div>
                <div className="flex gap-1.5">
                  {([0, 1, 2] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setSelectedCycle(c)}
                      className={`flex-1 rounded-full border px-2 py-1.5 text-xs font-bold ${
                        selectedCycle === c ? 'bg-black text-white border-neutral-950' : 'bg-white text-black'
                      }`}
                    >
                      ['First', 'Second', 'Third'][c]
                    </button>
                  ))}
                </div>
                <div className="rounded-xl bg-white p-4 border border-black">
                  <div className="text-xs font-semibold text-black/60">{cyclePricing[selectedCycle].label}</div>
                  <div className="mt-1 text-2xl font-black text-black">
                    ₹{cyclePricing[selectedCycle].rentInr} <span className="text-xs font-normal text-black/60">/ trip</span>
                  </div>
                  <p className="mt-1 text-xs text-black/70">{cyclePricing[selectedCycle].note}</p>
                </div>
                <Link href="/circular" className="inline-flex items-center gap-1 text-xs font-bold text-black underline">
                  See More <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <Compass className="h-4 w-4 text-black" />
                  What To Pack
                </div>
                <div className="rounded-xl bg-white p-4 border border-black space-y-2">
                  <div className="text-sm font-bold">
                    {circularSnap ? `${circularSnap.cityName}: ${circularSnap.minTempC}°C to ${circularSnap.maxTempC}°C` : 'Checking the weather...'}
                  </div>
                  <ul className="text-xs space-y-1 text-black list-disc pl-4">
                    <li>Warm jacket</li>
                    <li>Grippy boots</li>
                    <li>Warm drink kit</li>
                  </ul>
                </div>
                <Link href="/concierge" className="inline-flex items-center gap-1 text-xs font-bold text-black underline">
                  Open Packing Guide <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <CloudFog className="h-4 w-4 text-black" />
                  Hotel Pickup
                </div>
                <div className="rounded-xl bg-white p-4 border border-black space-y-2">
                  <div className="text-sm font-bold">{'Your road'}</div>
                  <div className="text-xs text-black/70">
                    Fog: <strong>{circularSnap && circularSnap.corridorVis < 50 ? 'Low' : 'Clear'}</strong>
                  </div>
                  <div className="text-xs text-black">
                    Pickup: <strong>{pickupShifted ? 'Later today' : 'Today'}</strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPickupShifted(true)}
                    className="mt-1 w-full rounded-full bg-black px-3 py-2 text-xs font-bold text-white hover:opacity-80"
                  >
                    {pickupShifted ? 'Moved Later ✓' : 'Move Pickup Later'}
                  </button>
                </div>
                <Link href="/fog-mode" className="inline-flex items-center gap-1 text-xs font-bold text-black underline">
                  Fog Care <ArrowUpRight className="h-3.5 w-3.5" />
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
            <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs font-semibold text-black">
              <MapPin className="h-3.5 w-3.5 text-black" />
              Plan A Trip
            </span>
            <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-black sm:text-4xl">
              Create Your Winter Trip
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-black/70">
              Add your trip. Find your things in My Space.
            </p>
          </div>
          <Link
            href="/personal"
            className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-4 py-2 text-xs font-bold text-black hover:bg-white"
          >
            Open My Space <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <form
          onSubmit={handleCreateTrip}
          className="grid gap-3 rounded-2xl border border-neutral-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5 items-end"
        >
          <label className="text-xs font-bold text-black/70">
            Where
            <select
              value={tripCity}
              onChange={(e) => setTripCity(e.target.value as 'MANALI' | 'GORAKHPUR' | 'NEW_DELHI' | 'SHIMLA')}
              className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold text-black"
            >
              <option value="MANALI">Manali</option>
              <option value="GORAKHPUR">Gorakhpur</option>
              <option value="NEW_DELHI">New Delhi</option>
              <option value="SHIMLA">Shimla</option>
            </select>
          </label>

          <label className="text-xs font-bold text-black/70">
            Arrive
            <input
              type="date"
              value={tripArrival}
              onChange={(e) => setTripArrival(e.target.value)}
              required
              className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold text-black"
            />
          </label>

          <label className="text-xs font-bold text-black/70">
            Leave
            <input
              type="date"
              value={tripDeparture}
              onChange={(e) => setTripDeparture(e.target.value)}
              required
              className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold text-black"
            />
          </label>

          <label className="text-xs font-bold text-black/70">
            Trip Name
            <input
              value={tripName}
              onChange={(e) => setTripName(e.target.value)}
              placeholder="e.g. Manali New Year Trip"
              className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold text-black"
            />
          </label>

          <button
            type="submit"
            disabled={creatingTrip}
            className="rounded-full bg-black px-5 py-2.5 text-xs font-bold text-white hover:opacity-80 disabled:opacity-60"
          >
            {creatingTrip ? 'Saving...' : 'Create Trip'}
          </button>
        </form>

        {createdTripMsg && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-4">
            <span className="inline-flex items-center gap-2 text-sm font-bold text-black">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {createdTripMsg}
            </span>
            <div className="flex gap-2">
              <Link
                href={`/catalog?city=${encodeURIComponent(tripCity)}`}
                className="rounded-full border border-neutral-200 bg-white px-3.5 py-1.5 text-xs font-bold text-black hover:bg-white"
              >
                Find Gear
              </Link>
              <Link
                href="/personal"
                className="inline-flex items-center gap-1 rounded-full bg-neutral-950 px-3.5 py-1.5 text-xs font-bold text-white"
              >
                View in My Space <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* Editorial "Go Somewhere Cold" 3-Column Card Grid */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-3xl font-extrabold tracking-tight text-black sm:text-4xl">
            Go Somewhere Cold
          </h2>
          <div className="flex flex-wrap gap-2">
            <Link href="/catalog" className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-4 py-1.5 text-xs font-semibold text-black hover:bg-white">
              <ShoppingBag className="h-3.5 w-3.5" /> Winter Gear
            </Link>
            <Link href="/family" className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-4 py-1.5 text-xs font-semibold text-black hover:bg-white">
              <Users className="h-3.5 w-3.5" /> Family Groups
            </Link>
            <Link href="/fog-mode" className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-4 py-1.5 text-xs font-semibold text-black hover:bg-white">
              <AlertTriangle className="h-3.5 w-3.5" /> Fog Care
            </Link>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {DESTINATIONS.map((dest) => (
            <Link
              key={dest.city}
              href={dest.href}
              className="group overflow-hidden rounded-3xl border border-neutral-200 bg-white shadow-sm transition hover:border-black hover:shadow-md"
            >
              <div
                className="h-52 w-full bg-black bg-cover bg-center transition duration-500 group-hover:scale-[1.03]"
                style={{
                  backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.45) 100%), url("${dest.img}")`,
                }}
              >
                <div className="flex h-full items-start justify-between p-4">
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-black">
                    {dest.tag}
                  </span>
                  <span className="rounded-full bg-black/60 px-2.5 py-1 text-xs font-bold text-white backdrop-blur-xs">
                    {dest.temp}
                  </span>
                </div>
              </div>
              <div className="p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-bold text-black">{dest.city}</h3>
                  <ArrowUpRight className="h-4 w-4 text-black transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </div>
                <p className="mt-1.5 text-sm text-black/70">{dest.desc}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
