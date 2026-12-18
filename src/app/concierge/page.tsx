'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Backpack,
  Compass,
  MapPin,
  Mic,
  Send,
  ShieldCheck,
  Shirt,
  Utensils,
  Volume2,
} from 'lucide-react';
import { useSpeechAlerts } from '@/hooks/useSpeechAlerts';
import { getItemImage } from '@/lib/item-images';
import type { ConciergeRecommendationPlan, RankedBundleCandidate } from '@/server/engines/graph-rag';

interface ConciergeResponse {
  readonly plan: ConciergeRecommendationPlan;
  readonly narrative: string;
  readonly llmProvider: string;
  readonly weatherDataSource?: 'LIVE' | 'REPLAY';
  readonly cityName?: string;
}

const PRESET_QUERIES = [
  {
    city: 'Manali · Senior',
    text: 'Warm lightweight layers for a 68-year-old going to Manali in sub-zero fog under ₹2,500, plus joint-friendly nutrition',
  },
  {
    city: 'Gorakhpur · Shaadi',
    text: 'Festive wedding winter clothes, NH-27 fog essentials, and diabetic-friendly snacks for Gorakhpur under ₹3,500',
  },
  {
    city: 'New Delhi · Fog',
    text: 'Packable winter jacket, smog N99 mask, powerbank, and throat-soothing nutrition for New Delhi under ₹3,000',
  },
  {
    city: 'Manali · Family & Kids',
    text: 'Kids snowsuit, warmers, goggles, and winter immunity snacks for a family trip to Manali under ₹4,000',
  },
  {
    city: 'Anti-Overbuy · Layover',
    text: 'Jacket for a 3-hour layover in Mumbai under ₹2,000',
  },
] as const;

function ItemCard({ candidate, isNutrition = false }: { candidate: RankedBundleCandidate; isNutrition?: boolean }) {
  const { item } = candidate;
  const imgUrl = getItemImage(item.skuId, item.category);
  const categoryLabel =
    item.category === 'OUTERWEAR'
      ? 'Outerwear'
      : item.category === 'MID_LAYER'
        ? 'Warm Layer'
        : item.category === 'FOOTWEAR'
          ? 'Footwear'
          : item.category === 'ACCESSORY'
            ? 'Trip Essential'
            : 'Food & Nutrition';

  return (
    <div className="group overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xs transition hover:border-neutral-400">
      <div
        className="relative h-40 w-full bg-neutral-200 bg-cover bg-center transition duration-500 group-hover:scale-[1.03]"
        style={{
          backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.06) 0%, rgba(0,0,0,0.35) 100%), url("${imgUrl}")`,
        }}
      >
        <div className="flex h-full items-start justify-between p-3">
          <span className="rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-bold text-neutral-900">
            {categoryLabel}
          </span>
          <span className="rounded-full bg-neutral-950/85 px-2.5 py-0.5 text-[11px] font-bold text-white">
            ★ {item.rating.toFixed(1)}
          </span>
        </div>
      </div>

      <div className="p-4 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-extrabold leading-snug text-neutral-950">{item.title}</h3>
          <span className="shrink-0 rounded-full bg-[#f7f6f2] border border-neutral-200 px-2.5 py-0.5 text-xs font-extrabold text-neutral-950">
            {isNutrition ? `₹${item.priceInr}` : `₹${item.rentalBasePriceInr} rent`}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-neutral-600">{item.description}</p>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-2 text-[11px] font-semibold text-neutral-500">
          <span>
            {item.weightGrams}g · {item.cityId ? item.cityId.replace('_', ' ') : 'All Cities'}
          </span>
          {!isNutrition && <span>Buy ₹{item.priceInr}</span>}
        </div>
        <div className="pt-1">
          <Link
            href={`/catalog?q=${encodeURIComponent(item.tags[0] || item.title.split(' ')[0] || '')}&city=${encodeURIComponent(item.cityId || 'MANALI')}&sku=${encodeURIComponent(item.skuId)}`}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-neutral-950 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-neutral-800"
          >
            Find in Catalog &amp; Rent / Buy
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function ConciergePage() {
  const { speakAlert, startVoiceInput, listening } = useSpeechAlerts();
  const [query, setQuery] = useState<string>(PRESET_QUERIES[0].text);
  const [result, setResult] = useState<ConciergeResponse | null>(null);
  const [loading, setLoading] = useState(false);

  async function runQuery(text: string) {
    setLoading(true);
    try {
      const res = await fetch('/api/concierge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: text }),
      });
      const data = await res.json();
      if (res.ok) {
        setResult(data);
        speakAlert(data.narrative);
      }
    } finally {
      setLoading(false);
    }
  }

  async function askConcierge(e?: React.FormEvent) {
    e?.preventDefault();
    await runQuery(query);
  }

  const clothesAndFootwear =
    result?.plan.clothingBundle.filter((c) => c.item.category !== 'ACCESSORY') ?? [];
  const tripAccessories =
    result?.plan.clothingBundle.filter((c) => c.item.category === 'ACCESSORY') ?? [];
  const foodAndNutrition = result?.plan.nutritionBundle ?? [];

  return (
    <div className="space-y-8 pb-12">
      {/* Header — Aligned with Editorial Alpine Home Theme */}
      <section className="rounded-3xl border border-neutral-200 bg-white p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-[#f7f6f2] px-3 py-1 text-xs font-semibold text-neutral-700">
              <Compass className="h-3.5 w-3.5 text-neutral-900" />
              Gorakhpur · New Delhi · Manali
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight text-neutral-950 sm:text-4xl">
              Destination Winter Packing &amp; Nutrition Guide
            </h1>
            <p className="max-w-2xl text-sm text-neutral-600">
              Describe your destination, age group, health needs, or budget. We match winter clothes, footwear, highway fog essentials, and warming travel food to arrival-day weather — without overbuying.
            </p>
          </div>
          {result?.weatherDataSource && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                result.weatherDataSource === 'LIVE'
                  ? 'border-emerald-300 bg-white text-[#14532d]'
                  : 'border-orange-300 bg-white text-[#9a3412]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  result.weatherDataSource === 'LIVE' ? 'bg-[#14532d]' : 'bg-[#9a3412]'
                }`}
              />
              Weather · {result.weatherDataSource}
            </span>
          )}
        </div>

        {/* Quick City & Trip Presets (Monochrome Neutral Pills) */}
        <div className="space-y-2">
          <div className="text-xs font-bold uppercase tracking-wider text-neutral-500">
            Quick Trip Ideas
          </div>
          <div className="flex flex-wrap gap-2">
            {PRESET_QUERIES.map((preset) => {
              const active = query === preset.text;
              return (
                <button
                  key={preset.city}
                  type="button"
                  onClick={() => {
                    setQuery(preset.text);
                    void runQuery(preset.text);
                  }}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'border-neutral-950 bg-neutral-950 text-white'
                      : 'border-neutral-300 bg-[#f7f6f2] text-neutral-800 hover:border-neutral-500 hover:bg-white'
                  }`}
                >
                  {preset.city}
                </button>
              );
            })}
          </div>
        </div>

        {/* Clean Monochrome Input Form */}
        <form onSubmit={askConcierge} className="space-y-4">
          <textarea
            rows={3}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full rounded-2xl border border-neutral-300 bg-[#f7f6f2] p-4 text-sm font-medium text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-950 focus:bg-white focus:outline-none"
            placeholder="Example: Festive wedding clothes, fog safety kit, and diabetic-friendly snacks for Gorakhpur under ₹3,500..."
          />

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-full bg-neutral-950 px-6 py-3 text-sm font-bold text-white transition hover:bg-neutral-800 disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              {loading ? 'Building Your Packing Plan...' : 'Get Weather-Matched Plan'}
            </button>

            <button
              type="button"
              onClick={() => startVoiceInput((transcript) => setQuery(transcript))}
              className={`inline-flex items-center gap-2 rounded-full border px-5 py-3 text-sm font-bold transition ${
                listening
                  ? 'border-[#7f1d1d] bg-[#7f1d1d] text-white'
                  : 'border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-100'
              }`}
            >
              <Mic className="h-4 w-4" />
              {listening ? 'Listening...' : 'Speak Request'}
            </button>
          </div>
        </form>
      </section>

      {/* Results Section */}
      {result && (
        <div className="space-y-8">
          {/* Weather & Plan Summary Card (Clean White with Dark Accent Text) */}
          <section className="rounded-3xl border border-neutral-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-neutral-950 px-3.5 py-1 text-xs font-bold text-white">
                  <MapPin className="h-3.5 w-3.5" />
                  {result.cityName ?? result.plan.weather.cityId} ({result.plan.weather.arrivalDateIso})
                </span>
                <span className="rounded-full border border-neutral-200 bg-[#f7f6f2] px-3 py-1 text-xs font-bold text-neutral-900">
                  {result.plan.weather.minTempC}°C to {result.plan.weather.maxTempC}°C · Visibility{' '}
                  {result.plan.weather.visibilityMeters}m
                </span>
                <span className="rounded-full border border-neutral-200 bg-[#f7f6f2] px-3 py-1 text-xs font-bold text-[#14532d]">
                  Est. Bundle Total: ₹{result.plan.totalBundleCostInr}
                </span>
              </div>

              <button
                type="button"
                onClick={() => speakAlert(result.narrative, true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-bold text-neutral-900 hover:bg-neutral-100"
              >
                <Volume2 className="h-3.5 w-3.5" /> Read Aloud
              </button>
            </div>

            <p className="border-l-4 border-neutral-950 pl-4 text-sm font-medium leading-relaxed text-neutral-900">
              {result.narrative}
            </p>

            <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-neutral-500">
              <span>
                Matched across <strong>{result.plan.subgraph.visitedNodes.length}</strong> connected city, climate, gear &amp; food items ({result.plan.subgraph.traversedEdges.length} links, {result.plan.subgraph.hopDepthReached} hops)
              </span>
            </div>
          </section>

          {/* Anti-Overbuying Notice (Clean White Card with Dark Orange Text Highlight) */}
          {result.plan.suppressedItems.length > 0 && (
            <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs space-y-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#9a3412] px-3 py-1 text-xs font-extrabold text-white">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Smart Anti-Overbuying Protection
                </span>
                <span className="text-xs font-bold text-[#9a3412]">
                  Skipped {result.plan.suppressedItems.length} heavy item(s) you don&apos;t need
                </span>
              </div>
              <ul className="space-y-1 pl-4 text-xs font-medium text-[#9a3412] list-disc">
                {result.plan.suppressedItems.map((s) => (
                  <li key={s.item.itemId}>
                    <strong>{s.item.title}:</strong> {s.suppressionReason}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* 1. Winter Clothes & Footwear */}
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Shirt className="h-5 w-5 text-neutral-950" />
              <h2 className="text-xl font-extrabold text-neutral-950">Winter Clothes &amp; Footwear</h2>
            </div>
            {clothesAndFootwear.length === 0 ? (
              <div className="rounded-2xl border border-neutral-200 bg-white p-5 text-sm text-neutral-600">
                No heavy outerwear needed for this forecast or short stop.
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {clothesAndFootwear.map((c) => (
                  <ItemCard key={c.item.itemId} candidate={c} />
                ))}
              </div>
            )}
          </section>

          {/* 2. Trip Necessaries & Fog Safety Gear */}
          {tripAccessories.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center gap-2">
                <Backpack className="h-5 w-5 text-neutral-950" />
                <h2 className="text-xl font-extrabold text-neutral-950">Trip Necessaries &amp; Fog Gear</h2>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {tripAccessories.map((c) => (
                  <ItemCard key={c.item.itemId} candidate={c} />
                ))}
              </div>
            </section>
          )}

          {/* 3. Festive Food & Warming Nutrition */}
          {foodAndNutrition.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center gap-2">
                <Utensils className="h-5 w-5 text-neutral-950" />
                <h2 className="text-xl font-extrabold text-neutral-950">Travel Food &amp; Warming Nutrition</h2>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {foodAndNutrition.map((n) => (
                  <ItemCard key={n.item.itemId} candidate={n} isNutrition />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
