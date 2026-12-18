'use client';

import React, { useState } from 'react';
import { Mic, Send, Sparkles, Volume2 } from 'lucide-react';
import { useSpeechAlerts } from '@/hooks/useSpeechAlerts';
import type { ConciergeRecommendationPlan } from '@/server/engines/graph-rag';

interface ConciergeResponse {
  readonly plan: ConciergeRecommendationPlan;
  readonly narrative: string;
  readonly llmProvider: string;
}

export default function ConciergePage() {
  const { speakAlert, startVoiceInput, listening } = useSpeechAlerts();
  const [query, setQuery] = useState(
    'Warm lightweight layers for a 68-year-old going to Manali in sub-zero fog under ₹2,500, plus joint-friendly nutrition',
  );
  const [result, setResult] = useState<ConciergeResponse | null>(null);
  const [loading, setLoading] = useState(false);

  async function askConcierge(e?: React.FormEvent) {
    e?.preventDefault();
    setLoading(true);
    try {
      const res = await fetch('/api/concierge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <Sparkles className="h-6 w-6 text-sky-700" />
          GraphRAG & Bedrock Winter Concierge (Voice + Text)
        </h1>
        <p className="text-sm opacity-80">
          Traverses the DynamoDB Adjacency Knowledge Graph (`City → ClimateProfile → FabricTech → GarmentSKU / NutritionKit`) grounded to arrival weather with anti-overbuying guardrails.
        </p>
      </div>

      <form onSubmit={askConcierge} className="space-y-3 rounded-2xl border p-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
        <textarea
          rows={3}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full rounded-xl border p-3 text-base"
          placeholder="Describe traveler age, destination, weather, budget, or health needs..."
        />
        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-700 px-5 py-3 font-bold text-white hover:bg-sky-800 disabled:opacity-60"
          >
            <Send className="h-4 w-4" />
            {loading ? 'Traversing Knowledge Graph...' : 'Recommend Grounded Collection'}
          </button>

          <button
            type="button"
            onClick={() => startVoiceInput((transcript) => setQuery(transcript))}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-3 font-bold ${
              listening ? 'bg-red-600 text-white' : 'bg-amber-300 text-black hover:bg-amber-400'
            }`}
          >
            <Mic className="h-4 w-4" />
            {listening ? 'Listening...' : 'Speak Request'}
          </button>

          <button
            type="button"
            onClick={() =>
              setQuery(
                'Jacket for a 3-hour layover in Mumbai under ₹2,000',
              )
            }
            className="rounded-xl border px-3 py-2 text-xs font-bold hover:bg-slate-100"
          >
            Test Anti-Overbuying (Mild Weather / Short Layover)
          </button>
        </div>
      </form>

      {result && (
        <div className="space-y-6">
          <div className="rounded-2xl border-2 border-sky-300 bg-sky-50 p-5 text-sky-950">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold">
                {result.plan.weather.cityId} Forecast ({result.plan.weather.arrivalDateIso}): {result.plan.weather.minTempC}°C to {result.plan.weather.maxTempC}°C • Visibility {result.plan.weather.visibilityMeters}m
              </div>
              <button
                type="button"
                onClick={() => speakAlert(result.narrative)}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-700 px-3 py-1 text-xs font-bold text-white"
              >
                <Volume2 className="h-3.5 w-3.5" /> Read Aloud
              </button>
            </div>
            <p className="mt-2 text-sm leading-relaxed">{result.narrative}</p>
            <div className="mt-3 text-xs font-semibold opacity-80">
              Subgraph: {result.plan.subgraph.visitedNodes.length} nodes, {result.plan.subgraph.traversedEdges.length} edges ({result.plan.subgraph.hopDepthReached} hops) • Provider: {result.llmProvider} • Bundle Total: ₹{result.plan.totalBundleCostInr}
            </div>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-3 rounded-2xl border p-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
              <h2 className="text-lg font-bold">Clothing & Footwear Collection</h2>
              {result.plan.clothingBundle.length === 0 ? (
                <p className="text-sm opacity-75">No heavy outerwear recommended (anti-overbuying guardrail active).</p>
              ) : (
                result.plan.clothingBundle.map((c) => (
                  <div key={c.item.itemId} className="rounded-xl border bg-slate-50 p-3 text-slate-900">
                    <div className="flex items-center justify-between font-bold">
                      <span>{c.item.title}</span>
                      <span className="text-sky-700">₹{c.item.rentalBasePriceInr} rent</span>
                    </div>
                    <div className="mt-1 text-xs opacity-80">{c.item.description}</div>
                    <div className="mt-2 text-xs font-semibold">
                      Score: {c.score.toFixed(2)} • Weight: {c.item.weightGrams}g • Buy: ₹{c.item.priceInr}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-3 rounded-2xl border p-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
              <h2 className="text-lg font-bold">Joint & Fog Nutrition + Guardrails</h2>
              {result.plan.nutritionBundle.map((n) => (
                <div key={n.item.itemId} className="rounded-xl border bg-emerald-50 p-3 text-emerald-950">
                  <div className="flex items-center justify-between font-bold">
                    <span>{n.item.title}</span>
                    <span>₹{n.item.priceInr}</span>
                  </div>
                  <div className="mt-1 text-xs">{n.item.description}</div>
                </div>
              ))}

              {result.plan.suppressedItems.length > 0 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-950">
                  <div className="font-bold">Anti-Overbuying Guardrail Suppressed {result.plan.suppressedItems.length} item(s):</div>
                  {result.plan.suppressedItems.map((s) => (
                    <div key={s.item.itemId} className="mt-1">• {s.item.title}: {s.suppressionReason}</div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
