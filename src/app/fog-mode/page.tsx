'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Clock, CloudFog, MapPin, Radio, Truck, Volume2 } from 'lucide-react';
import { useFogWebSocket } from '@/hooks/useFogWebSocket';
import { useSpeechAlerts } from '@/hooks/useSpeechAlerts';
import type { ActiveZoneOrder, CorridorHazard } from '@/server/domain/types';

function simpleStatus(status: string): string {
  if (status === 'AWAITING_DISPATCH') return 'Waiting for rider';
  if (status === 'OUT_FOR_DELIVERY') return 'Rider on the way';
  if (status === 'DELIVERED') return 'Delivered';
  return 'Scheduled';
}

export default function FogModePage() {
  const [corridorId, setCorridorId] = useState('GKP-NDLS-NH27');
  const [wsEndpoint, setWsEndpoint] = useState<string | null>(null);
  const { connected } = useFogWebSocket(corridorId, wsEndpoint);
  const { speakAlert } = useSpeechAlerts();

  const [hazards, setHazards] = useState<CorridorHazard[]>([]);
  const [liveCorridor, setLiveCorridor] = useState<{
    corridorName: string;
    visibilityMeters: number;
    temperatureC: number;
    fogAlertActive: boolean;
  } | null>(null);
  const [junctionAlert, setJunctionAlert] = useState<{
    junction: string;
    visibilityMeters: number;
    riskLevel: string;
    advisory: string;
  } | null>(null);
  const [userOrders, setUserOrders] = useState<ActiveZoneOrder[]>([]);
  const [awaitingZoneOrders, setAwaitingZoneOrders] = useState<ActiveZoneOrder[]>([]);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  async function refreshFogRadar() {
    const res = await fetch(
      `/api/fog-mode?corridorId=${encodeURIComponent(corridorId)}&cityZone=MANALI&skuId=SKU-DOWN-LT-01`,
    );
    const data = await res.json();
    setHazards(data.hazards ?? []);
    setLiveCorridor(data.liveCorridor ?? null);
    setJunctionAlert(data.junctionAlert ?? null);
    setUserOrders(data.userOrders ?? []);
    setAwaitingZoneOrders(data.awaitingZoneOrders ?? []);
    if (data.wsEndpoint) setWsEndpoint(data.wsEndpoint);
  }

  useEffect(() => {
    void refreshFogRadar();
  }, [corridorId]);

  async function reportBlackSpotHazard() {
    const res = await fetch('/api/fog-mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'REPORT_HAZARD',
        corridorId,
        hazardType: 'DENSE_FOG_BLACKSPOT',
        visibilityMeters: 22,
        description: 'Dense highway fog reported by traveler. Visibility under 25 meters.',
        triggerSosFamilyAlert: true,
      }),
    });
    await res.json();
    if (res.ok) {
      const msg = 'Dense fog reported along this highway. Your family group has been notified.';
      setStatusBanner(msg);
      speakAlert(msg, true);
      await refreshFogRadar();
    } else {
      setStatusBanner('We could not send your fog report right now. Please try again.');
    }
  }

  async function autoShiftSlots() {
    const res = await fetch('/api/fog-mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'SHIFT_DELIVERY_SLOTS', delayMinutes: 60 }),
    });
    const data = await res.json();
    if (res.ok) {
      setStatusBanner(`${data.updatedOrders.length} delivery and pickup slot(s) shifted 60 minutes later.`);
      await refreshFogRadar();
    }
  }

  async function triggerLocalRerouteBridge(order: ActiveZoneOrder) {
    const res = await fetch('/api/fog-mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'ATOMIC_LOCAL_REROUTE',
        cityZone: order.cityZone,
        skuId: order.skuId,
        sourceOrderId: order.orderId,
        sourceOrderVersion: order.version,
        freedUnitId: order.unitId,
      }),
    });
    await res.json();
    if (res.ok) {
      setStatusBanner('Local rider reassigned — your gear is being dispatched from the nearest hotel hub.');
      await refreshFogRadar();
    } else {
      setStatusBanner('Rent an item in Wear & Pass On first to test local rider reassignment.');
    }
  }

  return (
    <div className="space-y-8 pb-8">
      {/* Hero with realistic monochrome misty highway backdrop */}
      <section className="relative overflow-hidden rounded-3xl bg-neutral-950 text-white shadow-lg animate-fade-up">
        <div
          aria-hidden="true"
          className="winter-photo pointer-events-none absolute inset-0 bg-cover bg-center opacity-40"
          style={{
            backgroundImage:
              'url("https://images.unsplash.com/photo-1485236715568-ddc5ee6ca227?auto=format&fit=crop&w=1600&q=80")',
          }}
        />
        <div
          aria-hidden="true"
          className="fog-band pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/70 to-transparent"
        />
        <div className="relative p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <span className="font-grotesk inline-flex items-center gap-2 rounded-full border border-white/25 bg-black/60 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-white backdrop-blur-sm">
                <CloudFog className="h-3.5 w-3.5" />
                Highway Visibility &amp; Delay Protection
              </span>
              <h1 className="font-display text-4xl font-bold tracking-tight text-white sm:text-5xl">
                Fog Care &amp; <span className="font-display-italic font-normal">Corridor Alerts</span>
              </h1>
              <p className="text-sm leading-relaxed text-neutral-200">
                Monitor live highway visibility across North India winter corridors, warn fellow travelers and family about dense fog blackspots, and shift hotel deliveries automatically when trains or buses run late.
              </p>
            </div>
            <div className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white px-3.5 py-1.5 text-xs font-semibold text-neutral-900">
              <span className="live-dot" />
              <Radio className="h-3.5 w-3.5" />
              {connected ? 'Live Corridor Sync' : 'Connecting...'}
            </div>
          </div>

          {liveCorridor && (
            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-white/15 bg-black/55 px-4 py-3 backdrop-blur-sm">
                <div className="font-grotesk text-[11px] font-semibold uppercase tracking-wider text-neutral-300">
                  Active Corridor
                </div>
                <div className="mt-1 text-sm font-bold text-white">{liveCorridor.corridorName}</div>
              </div>
              <div className="rounded-2xl border border-white/15 bg-black/55 px-4 py-3 backdrop-blur-sm">
                <div className="font-grotesk text-[11px] font-semibold uppercase tracking-wider text-neutral-300">
                  Visibility
                </div>
                <div className="font-mono-tech mt-1 text-sm font-bold text-white">
                  {liveCorridor.visibilityMeters} meters
                </div>
              </div>
              <div className="rounded-2xl border border-white/15 bg-black/55 px-4 py-3 backdrop-blur-sm">
                <div className="font-grotesk text-[11px] font-semibold uppercase tracking-wider text-neutral-300">
                  Roadside Temperature
                </div>
                <div className="font-mono-tech mt-1 text-sm font-bold text-white">
                  {liveCorridor.temperatureC}°C
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {statusBanner && (
        <div className="rounded-2xl border border-black bg-neutral-950 p-4 text-sm font-medium text-white animate-fade-up">
          {statusBanner}
        </div>
      )}

      {junctionAlert && (
        <div className="rounded-2xl border border-neutral-900 bg-white p-5 shadow-sm animate-fade-up stagger-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-5 w-5 text-black" />
              <div className="font-bold text-black">Low-Visibility Advisory · {junctionAlert.junction}</div>
            </div>
            <button
              type="button"
              onClick={() => speakAlert(junctionAlert.advisory, true)}
              className="btn-press inline-flex items-center gap-1.5 rounded-full bg-neutral-950 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-neutral-800"
            >
              <Volume2 className="h-3.5 w-3.5" /> Read Advisory Aloud
            </button>
          </div>
          <p className="mt-2 text-sm text-neutral-700 leading-relaxed">
            {junctionAlert.advisory}
          </p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Left: Corridor Reports */}
        <div className="card-elevated rounded-3xl p-6 space-y-5 animate-fade-up stagger-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-bold text-black">Road Fog Reports</h2>
              <p className="text-xs text-neutral-500 mt-0.5">Select your route to view or report low-visibility zones.</p>
            </div>
            <select
              value={corridorId}
              onChange={(e) => setCorridorId(e.target.value)}
              className="rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-black focus:border-black focus:outline-none"
            >
              <option value="GKP-NDLS-NH27">NH-27 · Gorakhpur to Lucknow</option>
              <option value="YAMUNA-NH44-MANALI">NH-44 · Delhi towards Manali</option>
              <option value="NDLS-JCT-APPROACH">New Delhi Ring Road</option>
            </select>
          </div>

          <button
            type="button"
            onClick={reportBlackSpotHazard}
            className="btn-press w-full rounded-full bg-neutral-950 px-4 py-3 text-sm font-semibold text-white hover:bg-neutral-800"
          >
            Report Dense Fog &amp; Alert Family
          </button>

          <div className="space-y-2.5">
            {hazards.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-neutral-300 bg-neutral-50 p-5 text-center text-sm text-neutral-600">
                No active fog blackspot reports on this corridor right now.
              </div>
            ) : (
              hazards.map((h) => (
                <div
                  key={h.hazardId}
                  className="rounded-2xl border border-neutral-200 bg-neutral-50 p-4 text-sm text-black"
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-4 w-4" />
                      Dense Fog Alert
                    </span>
                    <span className="rounded-full bg-neutral-950 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                      +{h.penaltyMin} min buffer
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-neutral-600">{h.description}</p>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: Delivery Slot Shift & Local Rider Reassignment */}
        <div className="card-elevated rounded-3xl p-6 space-y-5 animate-fade-up stagger-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 font-display text-xl font-bold text-black">
                <Truck className="h-5 w-5" /> Your Winter Deliveries
              </h2>
              <p className="text-xs text-neutral-500 mt-0.5">
                Delayed by fog? Shift all hotel drop-offs by one hour in a single tap.
              </p>
            </div>
            <button
              type="button"
              onClick={autoShiftSlots}
              className="btn-press inline-flex items-center gap-1.5 rounded-full bg-neutral-950 px-3.5 py-2 text-xs font-semibold text-white hover:bg-neutral-800"
            >
              <Clock className="h-3.5 w-3.5" /> Shift Slots +60 min
            </button>
          </div>

          <div className="space-y-3">
            {userOrders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-neutral-300 bg-neutral-50 p-5 text-center text-sm text-neutral-600">
                No active gear deliveries yet. Rent winter wear in Wear &amp; Pass On to manage hotel drop-offs here.
              </div>
            ) : (
              userOrders.map((ord) => (
                <div
                  key={ord.orderId}
                  className="space-y-2.5 rounded-2xl border border-neutral-200 bg-neutral-50 p-4 text-sm text-black"
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span>{simpleStatus(ord.status)}</span>
                    <span className="text-xs text-neutral-600">{ord.deliverySlot.locationName}</span>
                  </div>
                  {ord.status === 'AWAITING_DISPATCH' && (
                    <button
                      type="button"
                      onClick={() => triggerLocalRerouteBridge(ord)}
                      className="btn-press rounded-full bg-neutral-950 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-neutral-800"
                    >
                      Dispatch From Nearest Hub
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="border-t border-neutral-200 pt-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              Nearby Travelers Waiting in Zone
            </div>
            {awaitingZoneOrders.length === 0 ? (
              <p className="mt-1.5 text-xs text-neutral-500">No other pending pickups in this zone.</p>
            ) : (
              <div className="mt-2 space-y-1">
                {awaitingZoneOrders.map((a) => (
                  <div key={a.orderId} className="text-xs font-medium text-neutral-800">
                    • {a.deliverySlot.locationName}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
