'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  CloudFog,
  Flame,
  Leaf,
  Recycle,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Users,
  Volume2,
  XCircle,
} from 'lucide-react';
import { useSpeechAlerts } from '@/hooks/useSpeechAlerts';

type ScenarioId = 'paneer' | 'rice' | 'circular';

interface BhojGuardResponse {
  batch: {
    batchId: string;
    eventTitle: string;
    status: string;
    workflowState: string;
    remainingSafeMinutes: number;
  };
  assessment: {
    foodClass: string;
    containerDepth: string;
    hoursUnrefrigerated: number;
    pickupEtaMinutes: number;
    ambientTempC: number;
    inDangerZone: boolean;
    remainingSafeMinutes: number;
    verdict: 'DONATE_TIER_A' | 'REHEAT_ONLY' | 'COMPOST_ONLY';
    recommendedRoute: string;
    bacillusCereusToxinRisk: boolean;
    reheatBlocked: boolean;
    borderlineMargin: boolean;
    reasons: string[];
  };
  explanation: {
    english: string;
    hindi: string;
    factCheckNote: string;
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

interface CedarCheckResult {
  allowed: boolean;
  decision: 'ALLOW' | 'DENY';
  policies: string[];
  reason: string;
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
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
        source === 'LIVE'
          ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
          : 'bg-amber-100 text-amber-900 border border-amber-300'
      }`}
    >
      <span className={`h-2 w-2 rounded-full ${source === 'LIVE' ? 'bg-emerald-600' : 'bg-amber-600'}`} />
      {label ? `${label}: ` : ''}
      {source}
    </span>
  );
}

const VERDICT_META = {
  DONATE_TIER_A: {
    label: 'Safe to Donate Now',
    cls: 'border-emerald-400 bg-emerald-50 text-emerald-950',
    icon: CheckCircle2,
  },
  REHEAT_ONLY: {
    label: 'Reheat Immediately Only (Do Not Donate)',
    cls: 'border-amber-400 bg-amber-50 text-amber-950',
    icon: Flame,
  },
  COMPOST_ONLY: {
    label: 'Compost / Bio-Gas Only (Unsafe to Eat)',
    cls: 'border-red-400 bg-red-50 text-red-950',
    icon: XCircle,
  },
};

export default function HomePage() {
  const { speakAlert } = useSpeechAlerts();
  const [activeScenario, setActiveScenario] = useState<ScenarioId>('paneer');

  // Scenario 1 & 2 state (BhojGuard)
  const [cityId, setCityId] = useState<'GORAKHPUR' | 'NEW_DELHI' | 'MANALI'>('GORAKHPUR');
  const [hoursOut, setHoursOut] = useState<number>(1.5);
  const [pickupEta, setPickupEta] = useState<number>(30);
  const [recipientType, setRecipientType] = useState<'COMMUNITY_KITCHEN' | 'ELDER_HOME' | 'ORPHANAGE'>('COMMUNITY_KITCHEN');
  const [result, setResult] = useState<BhojGuardResponse | null>(null);
  const [cedarCheck, setCedarCheck] = useState<CedarCheckResult | null>(null);
  const [timeoutMsg, setTimeoutMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Scenario 3 state (Circular + Weather + Fog Pickup)
  const [circularSnap, setCircularSnap] = useState<CircularWeatherSnapshot | null>(null);
  const [selectedCycle, setSelectedCycle] = useState<0 | 1 | 2>(0);
  const [pickupShifted, setPickupShifted] = useState(false);

  const runBhojGuard = useCallback(
    async (opts: {
      foodClass: 'DAIRY_PANEER' | 'COOKED_RICE';
      depth: 'SHALLOW' | 'MEDIUM' | 'DEEP';
      hours: number;
      eta: number;
      city: 'GORAKHPUR' | 'NEW_DELHI' | 'MANALI';
      batchId: string;
    }) => {
      setLoading(true);
      setCedarCheck(null);
      setTimeoutMsg(null);
      try {
        const res = await fetch('/api/bhojguard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'EVALUATE',
            batchId: opts.batchId,
            cityId: opts.city,
            foodClass: opts.foodClass,
            containerDepth: opts.depth,
            hoursUnrefrigerated: opts.hours,
            pickupEtaMinutes: opts.eta,
            servingsCount: opts.foodClass === 'DAIRY_PANEER' ? 95 : 120,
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

  // Initial load for Scenario 1 (zero-login, live weather)
  useEffect(() => {
    if (activeScenario === 'paneer') {
      void runBhojGuard({
        foodClass: 'DAIRY_PANEER',
        depth: 'SHALLOW',
        hours: hoursOut,
        eta: pickupEta,
        city: cityId,
        batchId: 'BATCH-SHAADI-PANEER-01',
      });
    } else if (activeScenario === 'rice') {
      void runBhojGuard({
        foodClass: 'COOKED_RICE',
        depth: 'DEEP',
        hours: hoursOut,
        eta: pickupEta,
        city: cityId,
        batchId: 'BATCH-SHAADI-RICE-02',
      });
    }
  }, [activeScenario, hoursOut, pickupEta, cityId, runBhojGuard]);

  // Load live Manali weather + NH-27 corridor visibility for Scenario 3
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

  async function testSafetyPolicy(policyAction: 'donate' | 'claim' | 'reheat' | 'compost') {
    if (!result) return;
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
    setCedarCheck({
      allowed,
      decision: allowed ? 'ALLOW' : 'DENY',
      policies: data.cedar?.determiningPolicies ?? ['safety-rule'],
      reason: data.cedar?.reasons?.[0] ?? data.error ?? 'Safety check complete.',
    });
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
              },
            }
          : prev,
      );
    }
  }

  function selectScenario(id: ScenarioId) {
    setActiveScenario(id);
    setCedarCheck(null);
    setTimeoutMsg(null);
    if (id === 'paneer') {
      setCityId('GORAKHPUR');
      setHoursOut(1.5);
      setPickupEta(30);
    } else if (id === 'rice') {
      setCityId('NEW_DELHI');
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
    { cycle: 0, label: 'First Trip (Brand New)', rentInr: 680, note: 'Fresh from local store • ₹35 hotel pickup & sanitization' },
    { cycle: 1, label: 'Second Trip (Freshly Sanitized)', rentInr: 540, note: '20% circular discount • Steam-sanitized & quality checked' },
    { cycle: 2, label: 'Third+ Trip (Value Floor Cap)', rentInr: 470, note: 'Protected quality floor cap (₹470) — never rented worn out' },
  ] as const;

  return (
    <div className="space-y-8">
      {/* Hero Banner — Zero Login Required */}
      <section className="rounded-3xl border border-amber-900/20 bg-gradient-to-br from-emerald-950 via-stone-900 to-amber-950 p-6 sm:p-8 text-amber-50 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 rounded-full bg-amber-400/20 px-3.5 py-1 text-xs font-bold text-amber-200">
            <ShieldCheck className="h-4 w-4" />
            No Sign-In Needed • Winter Air Isn&apos;t a Fridge (4°C – 60°C Is Still the Danger Zone)
          </span>
          {result && <SourceBadge source={result.weather.dataSource} label={`Weather (${result.weather.cityName})`} />}
        </div>

        <h1 className="font-display mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
          Vastra-Bhoj-Guard
        </h1>
        <p className="mt-2 max-w-3xl text-base text-amber-100/90">
          Your North India festive winter &amp; wedding companion: keep leftover shaadi meals safe before donating, pack and rent circular winter gear matched to arrival weather, and stay protected during dense highway fog.
        </p>

        {/* 3 Clickable Scenarios Right at the Top */}
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => selectScenario('paneer')}
            className={`rounded-2xl border-2 p-4 text-left transition ${
              activeScenario === 'paneer'
                ? 'border-amber-300 bg-amber-400 text-stone-950 shadow-md'
                : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <div className="text-xs font-bold uppercase tracking-wide opacity-80">Scenario 1</div>
            <div className="font-display mt-1 text-base font-bold">Wedding Paneer Buffet Slider</div>
            <div className="mt-1 text-xs opacity-90">Slide 1.5 hrs → 4.5 hrs, see live safety block &amp; auto-compost timeout.</div>
          </button>

          <button
            type="button"
            onClick={() => selectScenario('rice')}
            className={`rounded-2xl border-2 p-4 text-left transition ${
              activeScenario === 'rice'
                ? 'border-amber-300 bg-amber-400 text-stone-950 shadow-md'
                : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <div className="text-xs font-bold uppercase tracking-wide opacity-80">Scenario 2</div>
            <div className="font-display mt-1 text-base font-bold">Cooked Rice Toxin Guard</div>
            <div className="mt-1 text-xs opacity-90">Why reheating leftover wedding pulao cannot remove heat-stable toxins.</div>
          </button>

          <button
            type="button"
            onClick={() => selectScenario('circular')}
            className={`rounded-2xl border-2 p-4 text-left transition ${
              activeScenario === 'circular'
                ? 'border-amber-300 bg-amber-400 text-stone-950 shadow-md'
                : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <div className="text-xs font-bold uppercase tracking-wide opacity-80">Scenario 3</div>
            <div className="font-display mt-1 text-base font-bold">Circular Winter Wear &amp; Fog Pickup</div>
            <div className="mt-1 text-xs opacity-90">Cycle 0 → 1 → 2+ pricing, arrival weather picks &amp; fog-shifted hotel pickup.</div>
          </button>
        </div>
      </section>

      {/* Interactive Panel for Scenario 1 & Scenario 2 (BhojGuard) */}
      {(activeScenario === 'paneer' || activeScenario === 'rice') && (
        <section
          className="rounded-3xl border p-6 shadow-sm space-y-6"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
            <div>
              <h2 className="font-display text-2xl font-bold">
                {activeScenario === 'paneer'
                  ? 'BhojGuard: Wedding Paneer Buffet Safety Window'
                  : 'BhojGuard: Cooked Rice Heat-Stable Toxin Guard'}
              </h2>
              <p className="text-sm opacity-80">
                {activeScenario === 'paneer'
                  ? 'Move the slider from 1.5 hours to 4.5 hours to see how cool winter air still pushes dairy gravy past the safe donation limit.'
                  : 'Cooked rice left unrefrigerated in 4°C–60°C air can form Bacillus cereus toxins that survive reheating.'}
              </p>
            </div>
            {result && (
              <div className="flex flex-wrap items-center gap-2">
                <SourceBadge source={result.weather.dataSource} label="Live Weather" />
                <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-bold text-stone-800">
                  {result.weather.cityName}: {result.assessment.ambientTempC}°C
                </span>
              </div>
            )}
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Controls */}
            <div className="space-y-4 rounded-2xl border p-5" style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-color)' }}>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-semibold">
                  Event City (Live Temperature)
                  <select
                    value={cityId}
                    onChange={(e) => setCityId(e.target.value as 'GORAKHPUR' | 'NEW_DELHI' | 'MANALI')}
                    className="mt-1 w-full rounded-xl border bg-white px-3 py-2"
                  >
                    <option value="GORAKHPUR">Gorakhpur</option>
                    <option value="NEW_DELHI">New Delhi</option>
                    <option value="MANALI">Manali</option>
                  </select>
                </label>

                <label className="block text-sm font-semibold">
                  Intended Recipient
                  <select
                    value={recipientType}
                    onChange={(e) => setRecipientType(e.target.value as 'COMMUNITY_KITCHEN' | 'ELDER_HOME' | 'ORPHANAGE')}
                    className="mt-1 w-full rounded-xl border bg-white px-3 py-2"
                  >
                    <option value="COMMUNITY_KITCHEN">Community Kitchen</option>
                    <option value="ELDER_HOME">Elder Care Home (Strict Margin)</option>
                    <option value="ORPHANAGE">Children&apos;s Orphanage (Strict Margin)</option>
                  </select>
                </label>
              </div>

              <div>
                <div className="flex items-center justify-between text-sm font-bold">
                  <span>Hours Left Unrefrigerated</span>
                  <span className="rounded-lg bg-amber-800 px-2.5 py-0.5 text-white">{hoursOut.toFixed(1)} hrs</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={5.5}
                  step={0.5}
                  value={hoursOut}
                  onChange={(e) => setHoursOut(Number(e.target.value))}
                  className="mt-2 w-full accent-amber-800"
                />
                <div className="mt-1 flex justify-between text-xs opacity-75">
                  <span>0.5 hr (Fresh)</span>
                  <button type="button" onClick={() => setHoursOut(1.5)} className="underline font-semibold">1.5 hrs</button>
                  <button type="button" onClick={() => setHoursOut(3.0)} className="underline font-semibold">3.0 hrs</button>
                  <button type="button" onClick={() => setHoursOut(4.5)} className="underline font-semibold text-red-700">4.5 hrs (Expired)</button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-sm font-bold">
                  <span>NGO Pickup Travel Time</span>
                  <span>{pickupEta} min</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={90}
                  step={5}
                  value={pickupEta}
                  onChange={(e) => setPickupEta(Number(e.target.value))}
                  className="mt-2 w-full accent-amber-800"
                />
              </div>

              {/* Action Buttons to demonstrate Cedar Guardrails & Step Functions Timeout */}
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => testSafetyPolicy('donate')}
                  className="rounded-xl bg-amber-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-amber-900"
                >
                  Donate Anyway (Test Safety Rule)
                </button>
                {activeScenario === 'rice' && (
                  <button
                    type="button"
                    onClick={() => testSafetyPolicy('reheat')}
                    className="rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-800"
                  >
                    Try to Reheat Rice Anyway
                  </button>
                )}
                <button
                  type="button"
                  onClick={simulateCountdownTimeout}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-400 bg-white px-4 py-2.5 text-sm font-bold text-stone-900 hover:bg-stone-100"
                >
                  <Leaf className="h-4 w-4 text-emerald-700" />
                  Simulate Unclaimed Timeout → Compost
                </button>
              </div>
            </div>

            {/* Live Verdict & Bilingual Summary */}
            <div className="space-y-4">
              {loading && !result ? (
                <div className="rounded-2xl border p-6 text-sm opacity-75">Checking live temperature and food safety window...</div>
              ) : result && verdictInfo ? (
                <>
                  <div className={`rounded-2xl border-2 p-5 ${verdictInfo.cls}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <VerdictIcon className="h-6 w-6 shrink-0" />
                        <h3 className="font-display text-xl font-bold">{verdictInfo.label}</h3>
                      </div>
                      <div className="flex items-center gap-1.5 rounded-xl bg-white/80 px-3 py-1.5 text-sm font-extrabold text-stone-900">
                        <Clock className="h-4 w-4" />
                        {result.assessment.remainingSafeMinutes} min left
                      </div>
                    </div>

                    <p className="mt-3 text-sm font-medium">{result.explanation.english}</p>
                    <p className="font-hindi mt-2 rounded-xl bg-white/70 p-3 text-sm text-stone-900">
                      {result.explanation.hindi}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => speakAlert(result.explanation.english, true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-current/25 bg-white/80 px-3 py-1.5 text-xs font-bold text-stone-900 hover:bg-white"
                      >
                        <Volume2 className="h-3.5 w-3.5" /> Listen (English)
                      </button>
                      <button
                        type="button"
                        onClick={() => speakAlert(result.explanation.hindi, true)}
                        className="font-hindi inline-flex items-center gap-1.5 rounded-lg border border-current/25 bg-white/80 px-3 py-1.5 text-xs font-bold text-stone-900 hover:bg-white"
                      >
                        <Volume2 className="h-3.5 w-3.5" /> सुनें (हिंदी)
                      </button>
                    </div>
                  </div>

                  {cedarCheck && (
                    <div
                      className={`rounded-2xl border-2 p-4 ${
                        cedarCheck.allowed
                          ? 'border-emerald-400 bg-emerald-50 text-emerald-950'
                          : 'border-red-500 bg-red-50 text-red-950'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-bold">
                        <ShieldAlert className="h-5 w-5" />
                        Safety Policy Check: {cedarCheck.allowed ? 'ALLOWED' : 'BLOCKED (DENY)'}
                      </div>
                      <p className="mt-1 text-sm">{cedarCheck.reason}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {cedarCheck.policies.map((p) => (
                          <span key={p} className="rounded-md bg-white/80 px-2 py-0.5 text-xs font-semibold">
                            Rule: {p}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {timeoutMsg && (
                    <div className="rounded-2xl border-2 border-emerald-500 bg-emerald-50 p-4 text-emerald-950">
                      <div className="flex items-center gap-2 font-bold">
                        <Leaf className="h-5 w-5" />
                        Automatic Expiry Safeguard Triggered
                      </div>
                      <p className="mt-1 text-sm">{timeoutMsg}</p>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          </div>
        </section>
      )}

      {/* Interactive Panel for Scenario 3 (Circular Wear + Weather + Fog Pickup) */}
      {activeScenario === 'circular' && (
        <section
          className="rounded-3xl border p-6 shadow-sm space-y-6"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
            <div>
              <h2 className="font-display text-2xl font-bold">
                Circular Winter Wear, Weather Picks &amp; Fog-Synced Hotel Pickup
              </h2>
              <p className="text-sm opacity-80">
                Rent weather-calibrated gear at your destination, pass it on for a ₹35 hotel pickup &amp; sanitization fee, and auto-shift slots when highway fog delays your arrival.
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
            {/* Cycle 0 -> 1 -> 2+ Step-Down */}
            <div className="rounded-2xl border p-5 space-y-3" style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-color)' }}>
              <div className="flex items-center gap-2 font-bold">
                <Recycle className="h-5 w-5 text-emerald-700" />
                Cycle 0 → 1 → 2+ Price Step-Down
              </div>
              <div className="flex gap-2">
                {([0, 1, 2] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setSelectedCycle(c)}
                    className={`flex-1 rounded-xl border px-2 py-2 text-xs font-bold ${
                      selectedCycle === c ? 'bg-amber-800 text-white border-amber-900' : 'bg-white text-stone-800'
                    }`}
                  >
                    Cycle {c === 2 ? '2+' : c}
                  </button>
                ))}
              </div>
              <div className="rounded-xl bg-white p-4 border">
                <div className="text-xs font-semibold text-stone-500">{cyclePricing[selectedCycle].label}</div>
                <div className="font-display mt-1 text-2xl font-bold text-amber-900">
                  ₹{cyclePricing[selectedCycle].rentInr} <span className="text-sm font-normal text-stone-600">/ trip</span>
                </div>
                <p className="mt-1 text-xs text-stone-700">{cyclePricing[selectedCycle].note}</p>
              </div>
              <Link href="/circular" className="inline-flex items-center gap-1 text-sm font-bold text-amber-900 underline">
                Open Full Wear, Upgrade &amp; Return Studio <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            {/* Arrival-Day Weather Recommendation */}
            <div className="rounded-2xl border p-5 space-y-3" style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-color)' }}>
              <div className="flex items-center gap-2 font-bold">
                <Sparkles className="h-5 w-5 text-amber-800" />
                Weather-Calibrated Gear Pick
              </div>
              <div className="rounded-xl bg-white p-4 border space-y-2">
                <div className="text-sm font-bold">
                  {circularSnap ? `${circularSnap.cityName}: ${circularSnap.minTempC}°C to ${circularSnap.maxTempC}°C` : 'Loading arrival forecast...'}
                </div>
                <p className="text-xs text-stone-700">
                  Matched to arrival-day temperature so you don&apos;t overbuy heavy coats for mild plains stops:
                </p>
                <ul className="text-xs space-y-1 text-stone-800 list-disc pl-4">
                  <li>FeatherLite 800-Fill Parka (390g, senior-friendly magnetic zip)</li>
                  <li>Bata Snow Trek Anti-Slip Boots</li>
                  <li>Warming Turmeric-Ginger Joint Nutrition Kit</li>
                </ul>
              </div>
              <Link href="/concierge" className="inline-flex items-center gap-1 text-sm font-bold text-amber-900 underline">
                Customize Packing &amp; Nutrition Plan <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            {/* Fog-Shifted Hotel Pickup */}
            <div className="rounded-2xl border p-5 space-y-3" style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-color)' }}>
              <div className="flex items-center gap-2 font-bold">
                <CloudFog className="h-5 w-5 text-sky-800" />
                Fog-Synced Hotel Pickup
              </div>
              <div className="rounded-xl bg-white p-4 border space-y-2">
                <div className="text-sm font-bold">{circularSnap?.corridorName ?? 'NH-27 Winter Corridor'}</div>
                <div className="text-xs text-stone-700">
                  Current visibility: <strong>{circularSnap?.corridorVis ?? 32}m</strong>
                  {circularSnap && circularSnap.corridorVis < 50 ? ' (Dense Fog Alert < 50m)' : ''}
                </div>
                <div className="text-xs text-stone-800">
                  Hotel Pickup Slot:{' '}
                  <strong>{pickupShifted ? '10:45 AM (Auto-Shifted +45 min)' : '10:00 AM (Scheduled)'}</strong>
                </div>
                <button
                  type="button"
                  onClick={() => setPickupShifted(true)}
                  className="mt-2 w-full rounded-xl bg-sky-800 px-3 py-2 text-xs font-bold text-white hover:bg-sky-900"
                >
                  {pickupShifted ? 'Hotel Pickup Shifted for Fog Delay ✓' : 'Auto-Shift Hotel Pickup (+45 min Fog Delay)'}
                </button>
              </div>
              <Link href="/fog-mode" className="inline-flex items-center gap-1 text-sm font-bold text-amber-900 underline">
                Open Live Fog &amp; Local Swap Radar <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Explore All Pillars — Plain Language */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[
          {
            href: '/concierge',
            title: 'Destination Packing & Nutrition Guide',
            desc: 'Get clothing and warming nutrition recommendations matched to arrival-day weather — without overbuying.',
            icon: Sparkles,
          },
          {
            href: '/catalog',
            title: 'Winter Gear & Instant Search',
            desc: 'Filter by climate, city popularity, age group, price, and visitor reviews — or search brands like "bata" directly.',
            icon: ShoppingBag,
          },
          {
            href: '/circular',
            title: 'Wear, Upgrade & Pass-It-On',
            desc: 'Upload a photo of your existing winter coat for instant trade-in credit, or rent and return at your hotel for ₹30–₹40.',
            icon: Recycle,
          },
          {
            href: '/fog-mode',
            title: 'Highway Fog Alerts & Local Re-Routing',
            desc: 'Live < 50m fog advisories on NH-27 & Yamuna Expressway, auto-shifted hotel slots, and direct local garment swaps.',
            icon: AlertTriangle,
          },
          {
            href: '/family',
            title: 'Family & Wedding Event Groups',
            desc: 'Keep parents, relatives, and wedding coordinators synced on travel delays, fog alerts, and group packing.',
            icon: Users,
          },
        ].map((mod) => {
          const Icon = mod.icon;
          return (
            <Link
              key={mod.href}
              href={mod.href}
              className="group flex flex-col justify-between rounded-2xl border p-6 shadow-sm transition hover:border-amber-700 hover:shadow-md"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
            >
              <div>
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100 text-amber-900">
                  <Icon className="h-6 w-6" />
                </span>
                <h2 className="font-display mt-4 text-lg font-bold group-hover:text-amber-900">{mod.title}</h2>
                <p className="mt-2 text-sm opacity-80">{mod.desc}</p>
              </div>
              <div className="mt-4 inline-flex items-center gap-1 text-sm font-bold text-amber-900">
                Open <ArrowRight className="h-4 w-4" />
              </div>
            </Link>
          );
        })}
      </section>
    </div>
  );
}
