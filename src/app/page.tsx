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
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold tracking-wide ${
        source === 'LIVE'
          ? 'bg-white/90 text-emerald-900 border border-emerald-200'
          : 'bg-white/90 text-amber-900 border border-amber-200'
      }`}
    >
      <span className={`h-2 w-2 rounded-full ${source === 'LIVE' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
      {label ? `${label} · ` : ''}
      {source}
    </span>
  );
}

const VERDICT_META = {
  DONATE_TIER_A: {
    label: 'Safe to Donate Now',
    cls: 'border-emerald-300 bg-emerald-50/90 text-emerald-950',
    icon: CheckCircle2,
  },
  REHEAT_ONLY: {
    label: 'Reheat Immediately Only (Do Not Donate)',
    cls: 'border-amber-300 bg-amber-50/90 text-amber-950',
    icon: Flame,
  },
  COMPOST_ONLY: {
    label: 'Compost / Bio-Gas Only (Unsafe to Eat)',
    cls: 'border-red-300 bg-red-50/90 text-red-950',
    icon: XCircle,
  },
};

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
    { cycle: 0, label: 'First Trip (Brand New)', rentInr: 680, note: 'Fresh from local store · ₹35 hotel pickup & sanitization' },
    { cycle: 1, label: 'Second Trip (Freshly Sanitized)', rentInr: 540, note: '20% circular discount · Steam-sanitized & quality checked' },
    { cycle: 2, label: 'Third+ Trip (Quality Floor Cap)', rentInr: 470, note: 'Protected quality floor cap (₹470) — never rented worn out' },
  ] as const;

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

      {/* Editorial Bento Section — "Cold Air. Clear Direction." (3 Clickable Scenarios) */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-4xl font-extrabold tracking-tight text-neutral-950 sm:text-5xl">
            Cold Air. Clear Direction.
          </h2>
          <p className="max-w-md text-sm text-neutral-600">
            Click any of the three live scenarios below to test festive food safety, cooked rice toxin protection, or circular winter wear right away.
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left Tall Bento Card — Scenario 1 */}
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
                  Slide 1.5 hrs → 4.5 hrs · See live safety block &amp; auto-compost timeout
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between bg-white px-6 py-4">
              <div>
                <div className="text-lg font-bold text-neutral-950">Wedding Paneer Buffet Window</div>
                <div className="text-xs text-neutral-600">Test leftover shaadi gravy against live winter air temperature</div>
              </div>
              <ArrowUpRight className="h-5 w-5 text-neutral-900" />
            </div>
          </button>

          {/* Right Stacked Bento Cards — Scenarios 2 & 3 */}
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
        className="rounded-3xl border border-neutral-200 bg-white p-6 sm:p-8 shadow-sm space-y-6"
      >
        {(activeScenario === 'paneer' || activeScenario === 'rice') ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-4">
              <div>
                <h3 className="text-2xl font-extrabold tracking-tight text-neutral-950">
                  {activeScenario === 'paneer'
                    ? 'Wedding Paneer Buffet Safety Window'
                    : 'Cooked Rice Heat-Stable Toxin Guard'}
                </h3>
                <p className="mt-1 text-sm text-neutral-600">
                  {activeScenario === 'paneer'
                    ? 'Slide from 1.5 hours to 4.5 hours to see how winter air still pushes paneer past the safe donation limit.'
                    : 'Cooked rice left out in 4°C–60°C air can form heat-stable toxins that reheating cannot destroy.'}
                </p>
              </div>
              {result && (
                <div className="flex flex-wrap items-center gap-2">
                  <SourceBadge source={result.weather.dataSource} label="Live Weather" />
                  <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-bold text-neutral-900">
                    {result.weather.cityName}: {result.assessment.ambientTempC}°C
                  </span>
                </div>
              )}
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-5 rounded-2xl border border-neutral-200 bg-[#f7f6f2] p-5">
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
                    <button type="button" onClick={() => setHoursOut(1.5)} className="underline font-semibold">1.5 hrs (Safe)</button>
                    <button type="button" onClick={() => setHoursOut(3.0)} className="underline font-semibold">3.0 hrs (Tight)</button>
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
                    className="mt-2 w-full accent-neutral-950"
                  />
                </div>

                <div className="flex flex-wrap gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => testSafetyPolicy('donate')}
                    className="rounded-full bg-neutral-950 px-5 py-2.5 text-xs font-bold text-white hover:bg-neutral-800"
                  >
                    Donate Anyway (Test Safety Rule)
                  </button>
                  {activeScenario === 'rice' && (
                    <button
                      type="button"
                      onClick={() => testSafetyPolicy('reheat')}
                      className="rounded-full bg-red-700 px-5 py-2.5 text-xs font-bold text-white hover:bg-red-800"
                    >
                      Try to Reheat Rice Anyway
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={simulateCountdownTimeout}
                    className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-4 py-2.5 text-xs font-bold text-neutral-900 hover:bg-neutral-100"
                  >
                    <Leaf className="h-3.5 w-3.5 text-emerald-700" />
                    Simulate Unclaimed Timeout → Compost
                  </button>
                </div>
              </div>

              <div className="space-y-4">
                {loading && !result ? (
                  <div className="rounded-2xl border p-6 text-sm text-neutral-500">Checking live weather &amp; safety window...</div>
                ) : result && verdictInfo ? (
                  <>
                    <div className={`rounded-2xl border p-5 ${verdictInfo.cls}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <VerdictIcon className="h-5 w-5 shrink-0" />
                          <h4 className="text-lg font-extrabold">{verdictInfo.label}</h4>
                        </div>
                        <div className="flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-extrabold text-neutral-950 shadow-xs">
                          <Clock className="h-3.5 w-3.5" />
                          {result.assessment.remainingSafeMinutes} min left
                        </div>
                      </div>

                      <p className="mt-3 text-sm leading-relaxed">{result.explanation.english}</p>
                      <p className="font-hindi mt-2.5 rounded-xl bg-white/80 p-3 text-sm text-neutral-900">
                        {result.explanation.hindi}
                      </p>

                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => speakAlert(result.explanation.english, true)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-bold text-neutral-900 hover:bg-neutral-100"
                        >
                          <Volume2 className="h-3.5 w-3.5" /> Listen (English)
                        </button>
                        <button
                          type="button"
                          onClick={() => speakAlert(result.explanation.hindi, true)}
                          className="font-hindi inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-bold text-neutral-900 hover:bg-neutral-100"
                        >
                          <Volume2 className="h-3.5 w-3.5" /> सुनें (हिंदी)
                        </button>
                      </div>
                    </div>

                    {cedarCheck && (
                      <div
                        className={`rounded-2xl border p-4 ${
                          cedarCheck.allowed
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                            : 'border-red-400 bg-red-50 text-red-950'
                        }`}
                      >
                        <div className="flex items-center gap-2 text-sm font-extrabold">
                          <ShieldAlert className="h-4 w-4" />
                          Safety Policy Check: {cedarCheck.allowed ? 'ALLOWED' : 'BLOCKED (DENY)'}
                        </div>
                        <p className="mt-1 text-sm">{cedarCheck.reason}</p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {cedarCheck.policies.map((p) => (
                            <span key={p} className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold">
                              Rule: {p}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {timeoutMsg && (
                      <div className="rounded-2xl border border-emerald-400 bg-emerald-50 p-4 text-emerald-950">
                        <div className="flex items-center gap-2 text-sm font-extrabold">
                          <Leaf className="h-4 w-4" />
                          Automatic Expiry Safeguard Triggered
                        </div>
                        <p className="mt-1 text-sm">{timeoutMsg}</p>
                      </div>
                    )}
                  </>
                ) : null}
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
                  <Recycle className="h-4 w-4 text-emerald-700" />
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
