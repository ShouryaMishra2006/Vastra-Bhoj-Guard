'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowUpRight, CheckCircle2, MapPin, Search, ShoppingBag, Star } from 'lucide-react';
import { getItemImage } from '@/lib/item-images';
import type { CatalogItem, DestinationReview } from '@/server/domain/types';
import type { PersonalTrip } from '@/server/repositories/personal-space-repo';

const CITY_DEFAULT_CLIMATE: Record<string, string> = {
  MANALI: 'SUBZERO_FOG_WINDY',
  SHIMLA: 'SUBZERO_FOG_WINDY',
  GORAKHPUR: 'MILD_WINTER_DRY',
  NEW_DELHI: 'MILD_WINTER_DRY',
};

function CatalogContent() {
  const searchParams = useSearchParams();
  const initialQ = searchParams.get('q') || '';
  const initialCity = (searchParams.get('city') || 'MANALI').toUpperCase();
  const highlightSku = searchParams.get('sku') || '';

  const [mode, setMode] = useState<'general' | 'city'>('city');
  const [cityId, setCityId] = useState(initialCity);
  const [climate, setClimate] = useState(CITY_DEFAULT_CLIMATE[initialCity] || 'SUBZERO_FOG_WINDY');
  const [ageGroup, setAgeGroup] = useState('ANY');
  const [maxPrice, setMaxPrice] = useState(3000);
  const [keyword, setKeyword] = useState(initialQ);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [reviews, setReviews] = useState<DestinationReview[]>([]);
  const [trips, setTrips] = useState<PersonalTrip[]>([]);
  const [selectedTripId, setSelectedTripId] = useState<string>('');
  const [bookingMsg, setBookingMsg] = useState<string | null>(null);
  const [bookingBusy, setBookingBusy] = useState<string | null>(null);

  const fetchCatalog = useCallback(async (overrideKeyword?: string) => {
    const qVal = overrideKeyword !== undefined ? overrideKeyword : keyword;
    const params = new URLSearchParams({
      mode: qVal.trim() ? 'search' : mode,
      climate,
      cityId,
      ageGroup,
      maxPrice: String(maxPrice),
      q: qVal,
    });
    const res = await fetch(`/api/catalog?${params.toString()}`);
    const data = await res.json();
    setItems(data.items ?? []);
    setReviews(data.reviews ?? []);
  }, [keyword, mode, climate, cityId, ageGroup, maxPrice]);

  useEffect(() => {
    void fetchCatalog();
  }, [fetchCatalog]);

  useEffect(() => {
    async function loadTrips() {
      const res = await fetch('/api/personal-space');
      const data = await res.json();
      if (res.ok && Array.isArray(data.trips)) {
        setTrips(data.trips);
        const matching = data.trips.find((t: PersonalTrip) => t.destinationCity === cityId) ?? data.trips[0];
        if (matching) setSelectedTripId(matching.tripId);
      }
    }
    void loadTrips();
  }, [cityId]);

  async function bookItem(item: CatalogItem, orderType: 'RENT' | 'BUY') {
    setBookingBusy(`${item.itemId}:${orderType}`);
    setBookingMsg(null);
    try {
      const activeTrip = trips.find((t) => t.tripId === selectedTripId);
      const res = await fetch('/api/personal-space', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'BOOK_ITEM',
          tripId: activeTrip?.tripId,
          destinationCity: activeTrip?.destinationCity || item.cityId || cityId,
          itemId: item.itemId,
          skuId: item.skuId,
          itemTitle: item.title,
          category: item.category,
          orderType,
          pricePaidInr: orderType === 'RENT' ? item.rentalBasePriceInr : item.priceInr,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not place booking.');
      setBookingMsg(
        `${orderType === 'RENT' ? 'Rented' : 'Bought'} "${item.title}" for ${data.booking.tripTitle} (Order ${data.booking.bookingId}). Track live delivery & chat with ${data.booking.riderName} in My Space.`,
      );
    } catch (err) {
      setBookingMsg(err instanceof Error ? err.message : 'Booking failed.');
    } finally {
      setBookingBusy(null);
    }
  }

  return (
    <div className="space-y-8 pb-12">
      {/* Header & Search */}
      <section className="rounded-3xl border border-neutral-200 bg-white p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-[#f7f6f2] px-3 py-1 text-xs font-semibold text-neutral-700">
              <ShoppingBag className="h-3.5 w-3.5 text-neutral-900" />
              Search · Rent · Buy for Your Trip
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight text-neutral-950 sm:text-4xl">
              Winter Gear Catalog &amp; Instant Search
            </h1>
            <p className="max-w-2xl text-sm text-neutral-600">
              Find clothes, footwear, highway fog essentials, and warming travel food by city, climate, age group, or keyword (try &quot;bata&quot;, &quot;merino&quot;, &quot;shawl&quot;, or &quot;makhana&quot;). Book directly into your Personal Space with live rider tracking.
            </p>
          </div>
          <Link
            href="/personal"
            className="inline-flex items-center gap-1.5 rounded-full bg-neutral-950 px-4 py-2 text-xs font-bold text-white hover:bg-neutral-800"
          >
            Open My Space <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* Active Trip Selector */}
        {trips.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-[#f7f6f2] px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-bold text-neutral-800">
              <MapPin className="h-4 w-4 text-neutral-900" />
              Booking items for trip:
            </div>
            <select
              value={selectedTripId}
              onChange={(e) => setSelectedTripId(e.target.value)}
              className="rounded-full border border-neutral-300 bg-white px-4 py-1.5 text-xs font-bold text-neutral-950"
            >
              {trips.map((t) => (
                <option key={t.tripId} value={t.tripId}>
                  {t.tripTitle} ({t.arrivalDate} → {t.departureDate})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Filter Bar */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-xs font-bold text-neutral-600">
            Browse By
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as 'general' | 'city')}
              className="mt-1 w-full rounded-xl border border-neutral-300 bg-[#f7f6f2] px-3 py-2 text-sm font-semibold text-neutral-950"
            >
              <option value="city">City Popularity</option>
              <option value="general">All Cities (Climate)</option>
            </select>
          </label>

          <label className="text-xs font-bold text-neutral-600">
            Destination City
            <select
              value={cityId}
              onChange={(e) => {
                const next = e.target.value;
                setCityId(next);
                setClimate(CITY_DEFAULT_CLIMATE[next] || 'SUBZERO_FOG_WINDY');
              }}
              className="mt-1 w-full rounded-xl border border-neutral-300 bg-[#f7f6f2] px-3 py-2 text-sm font-semibold text-neutral-950"
            >
              <option value="MANALI">Manali</option>
              <option value="GORAKHPUR">Gorakhpur</option>
              <option value="NEW_DELHI">New Delhi</option>
            </select>
          </label>

          <label className="text-xs font-bold text-neutral-600">
            Weather Type
            <select
              value={climate}
              onChange={(e) => setClimate(e.target.value)}
              className="mt-1 w-full rounded-xl border border-neutral-300 bg-[#f7f6f2] px-3 py-2 text-sm font-semibold text-neutral-950"
            >
              <option value="SUBZERO_FOG_WINDY">Sub-Zero Snow &amp; Fog</option>
              <option value="MILD_WINTER_DRY">Mild Winter &amp; Plains Fog</option>
              <option value="RAIN_CHILL">Cold Rain &amp; Chill</option>
            </select>
          </label>

          <label className="text-xs font-bold text-neutral-600">
            Age Group
            <select
              value={ageGroup}
              onChange={(e) => setAgeGroup(e.target.value)}
              className="mt-1 w-full rounded-xl border border-neutral-300 bg-[#f7f6f2] px-3 py-2 text-sm font-semibold text-neutral-950"
            >
              <option value="ANY">All Travelers</option>
              <option value="SENIOR_60_PLUS">Seniors (60+)</option>
              <option value="FAMILY_KIDS">Families &amp; Kids</option>
              <option value="YOUNG_ADULT">Young Adults</option>
            </select>
          </label>

          <label className="text-xs font-bold text-neutral-600">
            Max Price: ₹{maxPrice}
            <input
              type="range"
              min={300}
              max={3000}
              step={50}
              value={maxPrice}
              onChange={(e) => setMaxPrice(Number(e.target.value))}
              className="mt-3 w-full accent-neutral-950"
            />
          </label>
        </div>

        {/* Keyword Search */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchCatalog();
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder='Search any item or brand e.g. "bata", "merino", "shawl", "flask", "makhana"...'
            className="flex-1 min-w-[220px] rounded-full border border-neutral-300 bg-[#f7f6f2] px-5 py-2.5 text-sm font-medium text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-full bg-neutral-950 px-6 py-2.5 text-sm font-bold text-white hover:bg-neutral-800"
          >
            <Search className="h-4 w-4" /> Search
          </button>
          {keyword && (
            <button
              type="button"
              onClick={() => {
                setKeyword('');
                void fetchCatalog('');
              }}
              className="rounded-full border border-neutral-300 bg-white px-4 py-2.5 text-xs font-bold text-neutral-800 hover:bg-neutral-100"
            >
              Clear
            </button>
          )}
        </form>

        {bookingMsg && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs">
            <div className="flex items-center gap-2 text-sm font-bold text-[#14532d]">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              {bookingMsg}
            </div>
            <Link
              href="/personal"
              className="inline-flex items-center gap-1 rounded-full bg-[#14532d] px-4 py-1.5 text-xs font-bold text-white hover:opacity-90"
            >
              Track Order in My Space <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}
      </section>

      {/* Catalog Grid */}
      <section className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => {
          const isHighlighted = highlightSku && item.skuId === highlightSku;
          const imgUrl = getItemImage(item.skuId, item.category);
          return (
            <div
              key={item.itemId}
              className={`group flex flex-col justify-between overflow-hidden rounded-3xl border bg-white shadow-xs transition ${
                isHighlighted
                  ? 'border-neutral-950 ring-2 ring-neutral-950'
                  : 'border-neutral-200 hover:border-neutral-400'
              }`}
            >
              <div>
                <div
                  className="h-44 w-full bg-neutral-200 bg-cover bg-center transition duration-500 group-hover:scale-[1.03]"
                  style={{
                    backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.06) 0%, rgba(0,0,0,0.35) 100%), url("${imgUrl}")`,
                  }}
                >
                  <div className="flex h-full items-start justify-between p-3">
                    <span className="rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-bold text-neutral-900">
                      {item.category.replace('_', ' ')}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-neutral-950/85 px-2.5 py-0.5 text-[11px] font-bold text-white">
                      <Star className="h-3 w-3 fill-white text-white" /> {item.rating.toFixed(1)}
                    </span>
                  </div>
                </div>

                <div className="p-5 space-y-2">
                  <h2 className="text-base font-extrabold text-neutral-950">{item.title}</h2>
                  <p className="text-xs leading-relaxed text-neutral-600">{item.description}</p>
                  <div className="text-[11px] font-semibold text-neutral-500">
                    {item.weightGrams}g · {item.cityId ? item.cityId.replace('_', ' ') : 'All Cities'}
                  </div>
                </div>
              </div>

              <div className="border-t border-neutral-100 p-4 pt-3 flex items-center gap-2">
                {item.category !== 'NUTRITION' && (
                  <button
                    type="button"
                    disabled={bookingBusy !== null}
                    onClick={() => void bookItem(item, 'RENT')}
                    className="flex-1 rounded-full bg-neutral-950 px-3.5 py-2 text-xs font-bold text-white hover:bg-neutral-800 disabled:opacity-60"
                  >
                    {bookingBusy === `${item.itemId}:RENT` ? 'Booking...' : `Rent ₹${item.rentalBasePriceInr}`}
                  </button>
                )}
                <button
                  type="button"
                  disabled={bookingBusy !== null}
                  onClick={() => void bookItem(item, 'BUY')}
                  className="flex-1 rounded-full border border-neutral-950 bg-white px-3.5 py-2 text-xs font-bold text-neutral-950 hover:bg-neutral-100 disabled:opacity-60"
                >
                  {bookingBusy === `${item.itemId}:BUY` ? 'Booking...' : `Buy ₹${item.priceInr}`}
                </button>
              </div>
            </div>
          );
        })}
      </section>

      {/* Recent Traveler Reviews for this City */}
      <section className="rounded-3xl border border-neutral-200 bg-white p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-extrabold text-neutral-950">
              Recent Traveler Reviews for {cityId.replace('_', ' ')}
            </h2>
            <p className="text-xs text-neutral-600">
              Verified post-trip ratings and comments shared by travelers who rented or bought gear for {cityId.replace('_', ' ')}.
            </p>
          </div>
          <Link href="/personal" className="text-xs font-bold text-neutral-950 underline">
            Finished your trip? Write a review in My Space →
          </Link>
        </div>

        {reviews.length === 0 ? (
          <p className="text-sm text-neutral-500">
            No traveler reviews for {cityId.replace('_', ' ')} yet. Be the first to rate your trip in My Space!
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {reviews.map((rev) => (
              <div key={rev.reviewId} className="rounded-2xl border border-neutral-200 bg-[#f7f6f2] p-4 space-y-1.5">
                <div className="flex items-center justify-between text-sm font-bold text-neutral-950">
                  <span>{rev.authorName}</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-neutral-950 px-2.5 py-0.5 text-xs text-white">
                    ★ {rev.rating.toFixed(1)}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-neutral-700">{rev.comment}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default function CatalogPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-neutral-500">Loading winter gear catalog...</div>}>
      <CatalogContent />
    </Suspense>
  );
}
