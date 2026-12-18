'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Clock, Radio, Repeat, Truck, Volume2 } from 'lucide-react';
import { useFogWebSocket } from '@/hooks/useFogWebSocket';
import { useSpeechAlerts } from '@/hooks/useSpeechAlerts';
import type { ActiveZoneOrder, CorridorHazard } from '@/server/domain/types';

export default function FogModePage() {
  const [corridorId, setCorridorId] = useState('GKP-NDLS-NH27');
  const { connected, mode } = useFogWebSocket(corridorId);
  const { speakAlert } = useSpeechAlerts();

  const [hazards, setHazards] = useState<CorridorHazard[]>([]);
  const [junctionAlert, setJunctionAlert] = useState<{
    junction: string;
    convergingTrains: number;
    stampedeRisk: string;
    advisory: string;
  } | null>(null);
  const [userOrders, setUserOrders] = useState<ActiveZoneOrder[]>([]);
  const [awaitingZoneOrders, setAwaitingZoneOrders] = useState<ActiveZoneOrder[]>([]);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  async function refreshFogRadar() {
    const res = await fetch(`/api/fog-mode?corridorId=${encodeURIComponent(corridorId)}&cityZone=MANALI&skuId=SKU-DOWN-LT-01`);
    const data = await res.json();
    setHazards(data.hazards ?? []);
    setJunctionAlert(data.junctionAlert ?? null);
    setUserOrders(data.userOrders ?? []);
    setAwaitingZoneOrders(data.awaitingZoneOrders ?? []);
  }

  useEffect(() => {
    refreshFogRadar();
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
        description: 'Traveler crowd alert: < 50m black-spot visibility and stalled traffic ahead.',
        triggerSosFamilyAlert: true,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      const msg = `Warning: Dense fog black-spot below 50 meters reported on ${corridorId}. Family group alerted.`;
      setStatusBanner(msg);
      speakAlert(msg, true);
      await refreshFogRadar();
    } else {
      setStatusBanner(data.error || 'Failed to report hazard');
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
      setStatusBanner(`Fog-synced delivery & pickup slots auto-shifted +60 min across ${data.updatedOrders.length} active order(s).`);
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
    const data = await res.json();
    if (res.ok) {
      setStatusBanner(
        `Atomic Local Bridge Complete! Rider re-routed directly to order ${data.targetOrder.orderId} in ${order.cityZone} without returning to warehouse.`,
      );
      await refreshFogRadar();
    } else {
      setStatusBanner(data.error || 'Re-route unavailable (ensure a rented order exists first)');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <AlertTriangle className="h-6 w-6 text-red-600" />
            Real-Time &ldquo;Fog Mode&rdquo; & Journey-Synced Logistics
          </h1>
          <p className="text-sm opacity-80">
            WebSocket (`wss://`) black-spot early warning (&lt; 50m), junction stampede advisories, auto-shifting delivery slots, and atomic local return-to-order re-routing.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-full border bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900">
          <Radio className="h-4 w-4 text-emerald-600" />
          {connected ? `Connected (${mode})` : 'Reconnecting...'}
        </div>
      </div>

      {statusBanner && (
        <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-sm font-bold text-amber-950">
          {statusBanner}
        </div>
      )}

      {junctionAlert && (
        <div className="rounded-2xl border-2 border-red-400 bg-red-50 p-5 text-red-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-extrabold">
              JUNCTION OVERCROWDING & STAMPEDE ADVISORY: {junctionAlert.junction}
            </div>
            <button
              type="button"
              onClick={() => speakAlert(junctionAlert.advisory, true)}
              className="inline-flex items-center gap-1 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-bold text-white"
            >
              <Volume2 className="h-4 w-4" /> Speak Advisory
            </button>
          </div>
          <p className="mt-1 text-sm">{junctionAlert.advisory}</p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-2xl border p-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold">Active Highway Fog Reports</h2>
            <select value={corridorId} onChange={(e) => setCorridorId(e.target.value)} className="rounded-lg border px-2 py-1.5 text-xs font-bold">
              <option value="GKP-NDLS-NH27">GKP-NDLS-NH27</option>
              <option value="YAMUNA-NH44-MANALI">YAMUNA-NH44-MANALI</option>
            </select>
          </div>

          <button
            type="button"
            onClick={reportBlackSpotHazard}
            className="w-full rounded-xl border-2 border-black bg-amber-400 px-4 py-3 font-extrabold text-black hover:bg-amber-500"
          >
            One-Tap Crowd Hazard &lt; 50m Fog Relay + Family SOS
          </button>

          <div className="space-y-2">
            {hazards.map((h) => (
              <div key={h.hazardId} className="rounded-xl border bg-slate-50 p-3 text-sm text-slate-900">
                <div className="flex items-center justify-between font-bold">
                  <span className="text-red-700">{h.hazardType} ({h.severity})</span>
                  <span>+{h.penaltyMin} min ETA impact</span>
                </div>
                <p className="mt-1 text-xs">{h.description}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border p-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-bold"><Truck className="h-5 w-5 text-sky-700" /> Fog-Synced Delivery & Local Re-Routing</h2>
            <button
              type="button"
              onClick={autoShiftSlots}
              className="inline-flex items-center gap-1 rounded-xl bg-sky-700 px-3 py-2 text-xs font-bold text-white"
            >
              <Clock className="h-3.5 w-3.5" /> Auto-Shift +60m
            </button>
          </div>

          <div className="space-y-3">
            {userOrders.length === 0 ? (
              <p className="text-sm opacity-75">Rent an item in the Circular tab to view live rider contact, auto-shifting slots, and atomic local re-routing.</p>
            ) : (
              userOrders.map((ord) => (
                <div key={ord.orderId} className="space-y-2 rounded-xl border bg-slate-50 p-3 text-sm text-slate-900">
                  <div className="flex items-center justify-between font-bold">
                    <span>{ord.orderId} • {ord.status}</span>
                    <span>Shifted +{ord.deliverySlot.shiftedByDelayMin}m</span>
                  </div>
                  <div className="text-xs">
                    Rider: {ord.riderName} ({ord.riderPhone}) • Hub: {ord.deliverySlot.locationName}
                  </div>
                  <ul className="space-y-1 text-xs opacity-80">
                    {ord.milestones.map((m, idx) => (
                      <li key={idx}>• {m.label}</li>
                    ))}
                  </ul>
                  {ord.status === 'AWAITING_DISPATCH' && (
                    <button
                      type="button"
                      onClick={() => triggerLocalRerouteBridge(ord)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      <Repeat className="h-3.5 w-3.5" /> Cancel & Atomic Local Re-Route to Zone Order
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="border-t pt-3">
            <div className="text-xs font-bold uppercase opacity-70">Zone Awaiting Dispatch Queue (`ZONE#MANALI#SKU#SKU-DOWN-LT-01`):</div>
            {awaitingZoneOrders.map((a) => (
              <div key={a.orderId} className="mt-1 text-xs font-semibold">
                • {a.orderId} ({a.status}) — {a.deliverySlot.locationName}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
