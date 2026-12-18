'use client';

import React, { useEffect, useState } from 'react';
import { Search, ShoppingBag, Star } from 'lucide-react';
import type { CatalogItem, DestinationReview } from '@/server/domain/types';

export default function CatalogPage() {
  const [mode, setMode] = useState<'general' | 'city'>('city');
  const [climate, setClimate] = useState('SUBZERO_FOG_WINDY');
  const [cityId, setCityId] = useState('MANALI');
  const [ageGroup, setAgeGroup] = useState('ANY');
  const [maxPrice, setMaxPrice] = useState(2500);
  const [keyword, setKeyword] = useState('');
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [reviews, setReviews] = useState<DestinationReview[]>([]);
  const [queriedPartitions, setQueriedPartitions] = useState<string[]>([]);

  async function fetchCatalog() {
    const params = new URLSearchParams({
      mode: keyword.trim() ? 'search' : mode,
      climate,
      cityId,
      ageGroup,
      maxPrice: String(maxPrice),
      q: keyword,
    });
    const res = await fetch(`/api/catalog?${params.toString()}`);
    const data = await res.json();
    setItems(data.items ?? []);
    setReviews(data.reviews ?? []);
    setQueriedPartitions(data.queriedPartitions ?? []);
  }

  useEffect(() => {
    fetchCatalog();
  }, [mode, climate, cityId, ageGroup, maxPrice]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <ShoppingBag className="h-6 w-6 text-sky-700" />
          DynamoDB Catalog, Age-Group GSIs & O(1) Sharded Keyword Search
        </h1>
        <p className="text-sm opacity-80">
          Zero table scans: queries `GeneralCatalogTable`, `CitySpecificCatalogTable` (sorted by destination purchase count), or `KeywordSearchIndexTable` (`TOKEN#keyword#shard`).
        </p>
      </div>

      <div className="grid gap-3 rounded-2xl border p-4 sm:grid-cols-2 lg:grid-cols-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
        <label className="text-xs font-bold">
          Catalog Mode
          <select value={mode} onChange={(e) => setMode(e.target.value as 'general' | 'city')} className="mt-1 w-full rounded-lg border px-2 py-2 text-sm">
            <option value="city">City Popularity</option>
            <option value="general">Climate Broad</option>
          </select>
        </label>

        <label className="text-xs font-bold">
          Climate Profile
          <select value={climate} onChange={(e) => setClimate(e.target.value)} className="mt-1 w-full rounded-lg border px-2 py-2 text-sm">
            <option value="SUBZERO_FOG_WINDY">SUBZERO_FOG_WINDY</option>
            <option value="MILD_WINTER_DRY">MILD_WINTER_DRY</option>
            <option value="RAIN_CHILL">RAIN_CHILL</option>
          </select>
        </label>

        <label className="text-xs font-bold">
          Destination City
          <select value={cityId} onChange={(e) => setCityId(e.target.value)} className="mt-1 w-full rounded-lg border px-2 py-2 text-sm">
            <option value="MANALI">MANALI</option>
            <option value="NEW_DELHI">NEW_DELHI</option>
          </select>
        </label>

        <label className="text-xs font-bold">
          Age-Group GSI-1
          <select value={ageGroup} onChange={(e) => setAgeGroup(e.target.value)} className="mt-1 w-full rounded-lg border px-2 py-2 text-sm">
            <option value="ANY">All (Primary Index)</option>
            <option value="SENIOR_60_PLUS">SENIOR_60_PLUS</option>
            <option value="ALL_AGES">ALL_AGES</option>
          </select>
        </label>

        <label className="text-xs font-bold">
          Max Price: ₹{maxPrice}
          <input type="range" min={300} max={3000} step={50} value={maxPrice} onChange={(e) => setMaxPrice(Number(e.target.value))} className="mt-2 w-full" />
        </label>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          fetchCatalog();
        }}
        className="flex gap-2"
      >
        <input
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder='Search inverted index e.g. "bata" or "merino"...'
          className="flex-1 rounded-xl border px-4 py-2.5"
        />
        <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-sky-700 px-5 py-2.5 font-bold text-white">
          <Search className="h-4 w-4" /> Search Index
        </button>
      </form>

      {queriedPartitions.length > 0 && (
        <div className="rounded-xl border border-sky-300 bg-sky-50 p-3 font-mono text-xs text-sky-950">
          O(1) Consistent-Hash Partitions Queried: {queriedPartitions.join(', ')}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <div key={item.itemId} className="flex flex-col justify-between rounded-2xl border p-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
            <div>
              <div className="flex items-center justify-between text-xs font-bold text-sky-700">
                <span>{item.category} • {item.ageGroup}</span>
                <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" /> {item.rating.toFixed(2)}</span>
              </div>
              <h2 className="mt-2 text-lg font-bold">{item.title}</h2>
              <p className="mt-1 text-sm opacity-80">{item.description}</p>
            </div>
            <div className="mt-4 flex items-center justify-between border-t pt-3 text-sm font-bold">
              <span>Buy: ₹{item.priceInr}</span>
              <span className="text-emerald-700">Rent from ₹{item.rentalBasePriceInr}</span>
            </div>
          </div>
        ))}
      </div>

      <section className="space-y-3 rounded-2xl border p-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
        <h2 className="text-lg font-bold">Recent Destination Visitor Reviews ({cityId})</h2>
        {reviews.map((rev) => (
          <div key={rev.reviewId} className="rounded-xl border bg-slate-50 p-3 text-sm text-slate-900">
            <div className="flex items-center justify-between font-bold">
              <span>{rev.authorName}</span>
              <span>★ {rev.rating.toFixed(1)}</span>
            </div>
            <p className="mt-1">{rev.comment}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
