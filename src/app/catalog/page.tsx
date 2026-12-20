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
      <section className="rounded-3xl border border-neutral-200 bg-white p-6 sm:p-8 shadow-sm space-y-6 animate-fade-up">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1 text-xs font-semibold text-neutral-800">
              <ShoppingBag className="h-3.5 w-3.5 text-black" />
              Search · Rent · Buy for Your Trip
            </span>
            <h1 className="font-display text-3xl font-bold tracking-tight text-black sm:text-4xl">
              Winter Gear Catalog
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-neutral-600">
              Browse sanitized winter coats, footwear, highway fog essentials, and warming travel food by city, climate, or brand. Book directly into your trip with hotel delivery.
            </p>
          </div>
          <Link
            href="/personal"
            className="btn-press inline-flex items-center gap-1.5 rounded-full bg-neutral-950 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800"
          >
            Open My Trips <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* Active Trip Selector */}
        {trips.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-bold text-black">
              <MapPin className="h-4 w-4 text-black" />
              Adding to trip:
            </div>
            <select
              value={selectedTripId}
              onChange={(e) => setSelectedTripId(e.target.value)}
              className="rounded-full border border-neutral-200 bg-white px-4 py-1.5 text-xs font-bold text-black"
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
            Look By
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as 'general' | 'city')}
              className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold text-black"
            >
              <option value="city">Most Loved Here</option>
              <option value="general">Everywhere</option>
            </select>
          </label>

          <label className="text-xs font-bold text-neutral-600">
            City
            <select
              value={cityId}
              onChange={(e) => {
                const next = e.target.value;
                setCityId(next);
                setClimate(CITY_DEFAULT_CLIMATE[next] || 'SUBZERO_FOG_WINDY');
              }}
              className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold text-black"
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
              className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold text-black"
            >
              <option value="SUBZERO_FOG_WINDY">Sub-Zero Snow &amp; Fog</option>
              <option value="MILD_WINTER_DRY">Mild Winter &amp; Plains Fog</option>
              <option value="RAIN_CHILL">Cold Rain &amp; Chill</option>
            </select>
          </label>

          <label className="text-xs font-bold text-neutral-600">
            Age
            <select
              value={ageGroup}
              onChange={(e) => setAgeGroup(e.target.value)}
              className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold text-black"
            >
              <option value="ANY">All Travelers</option>
              <option value="SENIOR_60_PLUS">Seniors (60+)</option>
              <option value="FAMILY_KIDS">Families &amp; Kids</option>
              <option value="YOUNG_ADULT">Young Adults</option>
            </select>
          </label>

          <label className="text-xs font-bold text-neutral-600">
            Up To: ₹{maxPrice}
            <input
              type="range"
              min={300}
              max={3000}
              step={50}
              value={maxPrice}
              onChange={(e) => setMaxPrice(Number(e.target.value))}
              className="mt-3 w-full accent-black"
            />
          </label>
        </div>

        {/* Search By Name */}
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
            className="flex-1 min-w-[220px] rounded-full border border-neutral-200 bg-white px-5 py-2.5 text-sm font-medium text-black focus:border-neutral-950 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-full bg-black px-6 py-2.5 text-sm font-bold text-white hover:opacity-80"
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
              className="rounded-full border border-neutral-200 bg-white px-4 py-2.5 text-xs font-bold text-black hover:bg-neutral-100"
            >
              Clear
            </button>
          )}
        </form>

        {bookingMsg && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-900 bg-neutral-950 p-4 text-white">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              {bookingMsg}
            </div>
            <Link
              href="/personal"
              className="btn-press inline-flex items-center gap-1 rounded-full bg-white px-4 py-1.5 text-xs font-bold text-black hover:bg-neutral-200"
            >
              Track Order in My Trips <ArrowUpRight className="h-3.5 w-3.5" />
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
              className={`card-elevated group flex flex-col justify-between overflow-hidden rounded-3xl ${
                isHighlighted ? 'border-neutral-950 ring-2 ring-black' : ''
              }`}
            >
              <div>
                <div className="relative h-44 w-full overflow-hidden bg-neutral-200">
                  <div
                    className="winter-photo absolute inset-0 bg-cover bg-center"
                    style={{
                      backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.45) 100%), url("${imgUrl}")`,
                    }}
                  />
                  <div className="relative flex h-full items-start justify-between p-3">
                    <span className="font-grotesk rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-black">
                      {item.category.replace('_', ' ')}
                    </span>
                    <span className="font-mono-tech inline-flex items-center gap-1 rounded-full bg-black/85 px-2.5 py-0.5 text-[11px] font-bold text-white">
                      <Star className="h-3 w-3 fill-white text-white" /> {item.rating.toFixed(1)}
                    </span>
                  </div>
                </div>

                <div className="p-5 space-y-2">
                  <h2 className="text-base font-extrabold text-black">{item.title}</h2>
                  <p className="text-xs leading-relaxed text-neutral-600">{item.description}</p>
                  <div className="text-[11px] font-semibold text-black/60">
                    {item.weightGrams}g · {item.cityId ? item.cityId.replace('_', ' ') : 'All Cities'}
                  </div>
                </div>
              </div>

              <div className="border-t border-black p-4 pt-3 flex items-center gap-2">
                {item.category !== 'NUTRITION' && (
                  <button
                    type="button"
                    disabled={bookingBusy !== null}
                    onClick={() => void bookItem(item, 'RENT')}
                    className="flex-1 rounded-full bg-black px-3.5 py-2 text-xs font-bold text-white hover:opacity-80 disabled:opacity-60"
                  >
                    {bookingBusy === `${item.itemId}:RENT` ? 'Booking...' : `Rent ₹${item.rentalBasePriceInr}`}
                  </button>
                )}
                <button
                  type="button"
                  disabled={bookingBusy !== null}
                  onClick={() => void bookItem(item, 'BUY')}
                  className="flex-1 rounded-full border border-neutral-950 bg-white px-3.5 py-2 text-xs font-bold text-black hover:bg-neutral-100 disabled:opacity-60"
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
            <h2 className="text-xl font-extrabold text-black">
              Recent Traveler Reviews for {cityId.replace('_', ' ')}
            </h2>
            <p className="text-xs text-neutral-600">
              Verified post-trip ratings and comments shared by travelers who rented or bought gear for {cityId.replace('_', ' ')}.
            </p>
          </div>
          <Link href="/personal" className="text-xs font-bold text-black underline">
            Finished your trip? Write a review in My Space →
          </Link>
        </div>

        {reviews.length === 0 ? (
          <p className="text-sm text-black/60">
            No traveler reviews for {cityId.replace('_', ' ')} yet. Be the first to rate your trip in My Space!
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {reviews.map((rev) => (
              <div key={rev.reviewId} className="rounded-2xl border border-neutral-200 bg-white p-4 space-y-1.5">
                <div className="flex items-center justify-between text-sm font-bold text-black">
                  <span>{rev.authorName}</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-black px-2.5 py-0.5 text-xs text-white">
                    ★ {rev.rating.toFixed(1)}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-black">{rev.comment}</p>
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
    <Suspense fallback={<div className="p-8 text-sm text-black/60">Loading winter gear catalog...</div>}>
      <CatalogContent />
    </Suspense>
  );
}
