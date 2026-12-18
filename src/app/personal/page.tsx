'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Briefcase,
  Calendar,
  CheckCircle2,
  MapPin,
  MessageCircle,
  Package,
  PhoneCall,
  Send,
  Star,
  Truck,
} from 'lucide-react';
import { getItemImage } from '@/lib/item-images';
import type { PersonalBooking, PersonalTrip, TrackingStage } from '@/server/repositories/personal-space-repo';

const STAGES: readonly { id: TrackingStage; label: string }[] = [
  { id: 'CONFIRMED', label: 'Confirmed' },
  { id: 'PACKED_SANITIZED', label: 'Packed & Sanitized' },
  { id: 'OUT_FOR_DELIVERY', label: 'Out for Delivery' },
  { id: 'DELIVERED', label: 'Delivered' },
];

export default function PersonalSpacePage() {
  const [trips, setTrips] = useState<PersonalTrip[]>([]);
  const [bookings, setBookings] = useState<PersonalBooking[]>([]);
  const [loading, setLoading] = useState(true);

  // Quick Create Trip state
  const [newCity, setNewCity] = useState('MANALI');
  const [arrivalDate, setArrivalDate] = useState(() => new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10));
  const [departureDate, setDepartureDate] = useState(() => new Date(Date.now() + 6 * 86400_000).toISOString().slice(0, 10));
  const [tripTitle, setTripTitle] = useState('');

  // Rider chat state per bookingId
  const [openChatId, setOpenChatId] = useState<string | null>(null);
  const [chatDrafts, setChatDrafts] = useState<Record<string, string>>({});

  // Post-trip review state per bookingId
  const [reviewRatings, setReviewRatings] = useState<Record<string, number>>({});
  const [reviewComments, setReviewComments] = useState<Record<string, string>>({});
  const [reviewNotice, setReviewNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/personal-space');
      const data = await res.json();
      if (res.ok) {
        setTrips(data.trips ?? []);
        setBookings(data.bookings ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function createTrip(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/personal-space', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'CREATE_TRIP',
        destinationCity: newCity,
        arrivalDate,
        departureDate,
        tripTitle: tripTitle.trim() || undefined,
      }),
    });
    if (res.ok) {
      setTripTitle('');
      await loadData();
    }
  }

  async function markTripCompleted(tripId: string) {
    await fetch('/api/personal-space', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'COMPLETE_TRIP', tripId }),
    });
    await loadData();
  }

  async function advanceOrderTracking(bookingId: string) {
    await fetch('/api/personal-space', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'ADVANCE_TRACKING', bookingId }),
    });
    await loadData();
  }

  async function sendRiderMessage(bookingId: string) {
    const text = (chatDrafts[bookingId] || '').trim();
    if (!text) return;
    setChatDrafts((prev) => ({ ...prev, [bookingId]: '' }));
    await fetch('/api/personal-space', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'MESSAGE_RIDER', bookingId, text }),
    });
    await loadData();
  }

  async function submitPostTripReview(booking: PersonalBooking) {
    const rating = reviewRatings[booking.bookingId] ?? 5;
    const comment = (reviewComments[booking.bookingId] || '').trim();
    if (comment.length < 4) return;

    const climateExperienced =
      booking.destinationCity === 'MANALI' || booking.destinationCity === 'SHIMLA'
        ? 'SUBZERO_FOG_WINDY'
        : 'MILD_WINTER_DRY';

    const reviewRes = await fetch('/api/catalog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        itemId: booking.itemId,
        cityId: booking.destinationCity,
        rating,
        comment: `[${booking.orderType === 'RENT' ? 'Rented' : 'Bought'} · ${booking.itemTitle}] ${comment}`,
        climateExperienced,
      }),
    });

    if (reviewRes.ok) {
      await fetch('/api/personal-space', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'MARK_REVIEWED', bookingId: booking.bookingId }),
      });
      setReviewNotice(
        `Thank you! Your ${rating}★ review for "${booking.itemTitle}" in ${booking.destinationCity.replace('_', ' ')} is now live for other travelers browsing that city.`,
      );
      await loadData();
    }
  }

  const tripById = new Map(trips.map((t) => [t.tripId, t]));

  return (
    <div className="space-y-10 pb-12">
      {/* Header */}
      <section className="rounded-3xl border border-neutral-200 bg-white p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-[#f7f6f2] px-3 py-1 text-xs font-semibold text-neutral-700">
              <Briefcase className="h-3.5 w-3.5 text-neutral-900" />
              Personal Space · Live Tracking · Post-Trip Reviews
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight text-neutral-950 sm:text-4xl">
              My Trips &amp; Booked Winter Gear
            </h1>
            <p className="max-w-2xl text-sm text-neutral-600">
              View your upcoming and past trips, track rented or bought winter items live, message your delivery rider directly, and share post-trip reviews to help other travelers visiting the same city.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/concierge"
              className="rounded-full border border-neutral-300 bg-white px-4 py-2 text-xs font-bold text-neutral-900 hover:bg-neutral-100"
            >
              Packing Guide
            </Link>
            <Link
              href="/catalog"
              className="inline-flex items-center gap-1 rounded-full bg-neutral-950 px-4 py-2 text-xs font-bold text-white hover:bg-neutral-800"
            >
              Rent / Buy Gear <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Create New Trip Form */}
        <form onSubmit={createTrip} className="grid gap-3 rounded-2xl border border-neutral-200 bg-[#f7f6f2] p-4 sm:grid-cols-2 lg:grid-cols-5 items-end">
          <label className="text-xs font-bold text-neutral-600">
            Destination City
            <select
              value={newCity}
              onChange={(e) => setNewCity(e.target.value)}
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
              value={arrivalDate}
              onChange={(e) => setArrivalDate(e.target.value)}
              required
              className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm font-semibold text-neutral-950"
            />
          </label>
          <label className="text-xs font-bold text-neutral-600">
            Departure Date
            <input
              type="date"
              value={departureDate}
              onChange={(e) => setDepartureDate(e.target.value)}
              required
              className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm font-semibold text-neutral-950"
            />
          </label>
          <label className="text-xs font-bold text-neutral-600">
            Trip Name (Optional)
            <input
              value={tripTitle}
              onChange={(e) => setTripTitle(e.target.value)}
              placeholder="e.g. Family Winter Trip"
              className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm font-semibold text-neutral-950"
            />
          </label>
          <button
            type="submit"
            className="rounded-full bg-neutral-950 px-5 py-2.5 text-xs font-bold text-white hover:bg-neutral-800"
          >
            + Create Trip
          </button>
        </form>
      </section>

      {reviewNotice && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs">
          <div className="flex items-center gap-2 text-sm font-bold text-[#14532d]">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            {reviewNotice}
          </div>
          <Link href="/catalog" className="text-xs font-bold text-neutral-950 underline">
            See Review in Winter Gear Catalog →
          </Link>
        </div>
      )}

      {/* My Trips Grid */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Calendar className="h-5 w-5 text-neutral-950" />
          <h2 className="text-xl font-extrabold text-neutral-950">My Trips</h2>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-neutral-200 bg-white p-6 text-sm text-neutral-500">
            Loading your trips...
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {trips.map((trip) => {
              const tripBookings = bookings.filter((b) => b.tripId === trip.tripId);
              return (
                <div key={trip.tripId} className="rounded-3xl border border-neutral-200 bg-white p-5 shadow-xs space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-neutral-500 flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" /> {trip.destinationCity.replace('_', ' ')}
                      </div>
                      <h3 className="mt-0.5 text-lg font-extrabold text-neutral-950">{trip.tripTitle}</h3>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold text-white ${
                        trip.status === 'COMPLETED' ? 'bg-[#14532d]' : 'bg-neutral-950'
                      }`}
                    >
                      {trip.status}
                    </span>
                  </div>

                  <div className="rounded-xl border border-neutral-200 bg-[#f7f6f2] px-3 py-2 text-xs font-semibold text-neutral-800">
                    Arrival: <strong>{trip.arrivalDate}</strong> · Departure: <strong>{trip.departureDate}</strong>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-xs font-semibold text-neutral-600">
                      {tripBookings.length} booked item(s)
                    </span>
                    <div className="flex gap-2">
                      <Link
                        href={`/catalog?city=${encodeURIComponent(trip.destinationCity)}`}
                        className="rounded-full border border-neutral-300 bg-white px-3 py-1 text-xs font-bold text-neutral-900 hover:bg-neutral-100"
                      >
                        Add Gear
                      </Link>
                      {trip.status !== 'COMPLETED' && (
                        <button
                          type="button"
                          onClick={() => void markTripCompleted(trip.tripId)}
                          className="rounded-full bg-neutral-950 px-3 py-1 text-xs font-bold text-white hover:bg-neutral-800"
                        >
                          End Trip &amp; Review
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Booked Items (Rented & Bought) + Live Tracking + Rider Chat + Post-Trip Review */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Package className="h-5 w-5 text-neutral-950" />
          <h2 className="text-xl font-extrabold text-neutral-950">My Booked Items &amp; Live Delivery</h2>
        </div>

        {bookings.length === 0 ? (
          <div className="rounded-3xl border border-neutral-200 bg-white p-8 text-center space-y-3">
            <p className="text-sm font-semibold text-neutral-700">
              You haven&apos;t rented or bought any items yet.
            </p>
            <p className="text-xs text-neutral-500">
              Start in the Packing Guide or Winter Gear Catalog to rent or buy items for your trip.
            </p>
            <div className="flex justify-center gap-2 pt-1">
              <Link
                href="/concierge"
                className="rounded-full border border-neutral-300 bg-white px-4 py-2 text-xs font-bold text-neutral-900"
              >
                Open Packing Guide
              </Link>
              <Link
                href="/catalog"
                className="rounded-full bg-neutral-950 px-4 py-2 text-xs font-bold text-white"
              >
                Browse Winter Gear
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {bookings.map((b) => {
              const parentTrip = tripById.get(b.tripId);
              const stageIdx = STAGES.findIndex((s) => s.id === b.trackingStage);
              const tripCompleted = parentTrip?.status === 'COMPLETED';
              const chatOpen = openChatId === b.bookingId;
              const currentRating = reviewRatings[b.bookingId] ?? 5;

              return (
                <div key={b.bookingId} className="rounded-3xl border border-neutral-200 bg-white p-5 sm:p-6 shadow-xs space-y-5">
                  <div className="flex flex-col sm:flex-row gap-4">
                    <div
                      className="h-28 w-full sm:w-36 shrink-0 rounded-2xl bg-neutral-200 bg-cover bg-center"
                      style={{ backgroundImage: `url("${getItemImage(b.skuId, b.category)}")` }}
                    />
                    <div className="flex-1 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-neutral-950 px-3 py-0.5 text-xs font-extrabold text-white">
                            {b.orderType === 'RENT' ? 'RENTED' : 'BOUGHT'} for {b.destinationCity.replace('_', ' ')}
                          </span>
                          <span className="rounded-full border border-neutral-200 bg-[#f7f6f2] px-2.5 py-0.5 text-xs font-semibold text-neutral-700">
                            {b.tripTitle}
                          </span>
                        </div>
                        <span className="text-sm font-extrabold text-neutral-950">
                          ₹{b.pricePaidInr}
                          {b.sanitizationFeeInr > 0 && (
                            <span className="text-xs font-normal text-neutral-500"> (+₹{b.sanitizationFeeInr} return fee)</span>
                          )}
                        </span>
                      </div>

                      <h3 className="text-lg font-extrabold text-neutral-950">{b.itemTitle}</h3>
                      <div className="text-xs text-neutral-600">
                        Order <strong>{b.bookingId}</strong> · Drop-off: <strong>{b.deliveryHotel}</strong>
                      </div>
                    </div>
                  </div>

                  {/* Live 4-Step Order Tracking */}
                  <div className="rounded-2xl border border-neutral-200 bg-[#f7f6f2] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-extrabold text-neutral-950">
                        <Truck className="h-4 w-4 text-[#14532d]" />
                        Live Order Tracking ·{' '}
                        <span className="text-[#14532d]">
                          {b.trackingStage === 'DELIVERED'
                            ? 'Delivered'
                            : `ETA ~${b.etaMinutes} min`}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {b.trackingStage !== 'DELIVERED' && (
                          <button
                            type="button"
                            onClick={() => void advanceOrderTracking(b.bookingId)}
                            className="rounded-full bg-neutral-950 px-3.5 py-1 text-xs font-bold text-white hover:bg-neutral-800"
                          >
                            Update Live Status →
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setOpenChatId(chatOpen ? null : b.bookingId)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-neutral-950 bg-white px-3.5 py-1 text-xs font-bold text-neutral-950 hover:bg-neutral-100"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          {chatOpen ? 'Hide Rider Chat' : `Talk to ${b.riderName}`}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {STAGES.map((st, idx) => {
                        const done = idx <= stageIdx;
                        return (
                          <div
                            key={st.id}
                            className={`rounded-xl border px-3 py-2 text-xs font-bold ${
                              done
                                ? 'border-neutral-950 bg-neutral-950 text-white'
                                : 'border-neutral-300 bg-white text-neutral-400'
                            }`}
                          >
                            {idx + 1}. {st.label}
                          </div>
                        );
                      })}
                    </div>

                    {/* Talk to Delivery Person Drawer */}
                    {chatOpen && (
                      <div className="mt-3 rounded-2xl border border-neutral-200 bg-white p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-2">
                          <div className="text-xs">
                            <div className="font-extrabold text-neutral-950">{b.riderName}</div>
                            <div className="text-neutral-500">{b.riderVehicle}</div>
                          </div>
                          <a
                            href={`tel:${b.riderPhone}`}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#14532d] px-3.5 py-1.5 text-xs font-bold text-white"
                          >
                            <PhoneCall className="h-3.5 w-3.5" /> Call {b.riderPhone}
                          </a>
                        </div>

                        <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                          {b.messages.map((m, idx) => (
                            <div
                              key={idx}
                              className={`rounded-xl px-3 py-2 text-xs ${
                                m.sender === 'USER'
                                  ? 'ml-8 bg-neutral-950 text-white'
                                  : 'mr-8 bg-[#f7f6f2] text-neutral-900 border border-neutral-200'
                              }`}
                            >
                              <div className="font-bold opacity-75 mb-0.5">
                                {m.sender === 'USER' ? 'You' : b.riderName}
                              </div>
                              {m.text}
                            </div>
                          ))}
                        </div>

                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void sendRiderMessage(b.bookingId);
                          }}
                          className="flex gap-2"
                        >
                          <input
                            value={chatDrafts[b.bookingId] || ''}
                            onChange={(e) =>
                              setChatDrafts((prev) => ({ ...prev, [b.bookingId]: e.target.value }))
                            }
                            placeholder='Message rider e.g. "Leave at hotel reception" or "Delayed by fog"...'
                            className="flex-1 rounded-full border border-neutral-300 bg-[#f7f6f2] px-4 py-2 text-xs font-medium text-neutral-950 focus:bg-white focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="inline-flex items-center gap-1 rounded-full bg-neutral-950 px-4 py-2 text-xs font-bold text-white hover:bg-neutral-800"
                          >
                            <Send className="h-3.5 w-3.5" /> Send
                          </button>
                        </form>
                      </div>
                    )}
                  </div>

                  {/* Post-Trip Review & Rating Section (Shown when Trip is Completed or Item is Delivered) */}
                  {(tripCompleted || b.trackingStage === 'DELIVERED') && !b.reviewed && (
                    <div className="rounded-2xl border border-neutral-300 bg-white p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-extrabold text-neutral-950">
                            How was your trip &amp; {b.itemTitle}?
                          </div>
                          <div className="text-xs text-neutral-600">
                            Your rating and review will be shown to other travelers ordering for {b.destinationCity.replace('_', ' ')}.
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              onClick={() =>
                                setReviewRatings((prev) => ({ ...prev, [b.bookingId]: star }))
                              }
                              className="p-1"
                              aria-label={`Rate ${star} stars`}
                            >
                              <Star
                                className={`h-5 w-5 ${
                                  star <= currentRating
                                    ? 'fill-neutral-950 text-neutral-950'
                                    : 'text-neutral-300'
                                }`}
                              />
                            </button>
                          ))}
                        </div>
                      </div>

                      <textarea
                        rows={2}
                        value={reviewComments[b.bookingId] || ''}
                        onChange={(e) =>
                          setReviewComments((prev) => ({ ...prev, [b.bookingId]: e.target.value }))
                        }
                        placeholder={`Share how "${b.itemTitle}" performed in ${b.destinationCity.replace('_', ' ')} and any winter tips for other travelers...`}
                        className="w-full rounded-xl border border-neutral-300 bg-[#f7f6f2] p-3 text-xs font-medium text-neutral-950 focus:bg-white focus:outline-none"
                      />

                      <button
                        type="button"
                        onClick={() => void submitPostTripReview(b)}
                        className="rounded-full bg-[#14532d] px-5 py-2 text-xs font-bold text-white hover:opacity-90"
                      >
                        Publish {currentRating}★ Review for {b.destinationCity.replace('_', ' ')} Travelers
                      </button>
                    </div>
                  )}

                  {b.reviewed && (
                    <div className="text-xs font-bold text-[#14532d] flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4" />
                      Review published to {b.destinationCity.replace('_', ' ')} catalog for other travelers.
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
