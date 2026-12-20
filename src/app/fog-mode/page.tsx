'use client';

import React, { useEffect, useState } from 'react';
import { Clock, Radio, Truck, Volume2 } from 'lucide-react';
import { useFogWebSocket } from '@/hooks/useFogWebSocket';
import { useSpeechAlerts } from '@/hooks/useSpeechAlerts';
import { SnowmanGuide } from '@/components/ambient/SnowmanGuide';
import type { ActiveZoneOrder, CorridorHazard } from '@/server/domain/types';

function simpleStatus(status: string): string {
  if (status === 'AWAITING_DISPATCH') return 'Waiting for a rider';
  if (status === 'OUT_FOR_DELIVERY') return 'Rider on the way';
  if (status === 'DELIVERED') return 'Delivered';
  return 'On track';
}

export default function FogModePage() {
  const [corridorId, setCorridorId] = useState('GKP-NDLS-NH27');
  const { connected } = useFogWebSocket(corridorId);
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
        description: 'Traveler needs help in dense fog.',
        triggerSosFamilyAlert: true,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      const msg = 'Fog reported. Your family has been told.';
      setStatusBanner(msg);
      speakAlert(msg, true);
      await refreshFogRadar();
    } else {
      setStatusBanner('We could not send that. Please try again.');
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
      setStatusBanner(`${data.updatedOrders.length} trip time(s) moved an hour later.`);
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
      setStatusBanner('Your rider is on the way.');
      await refreshFogRadar();
    } else {
      setStatusBanner('Rent something first to use this.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <SnowmanGuide mood="help" className="h-20 w-20 shrink-0" />
          <div>
            <h1 className="text-3xl font-black tracking-tight text-black">Fog Care</h1>
            <p className="mt-1 text-sm text-black/70">See fog on your road. Tell others. Move your ride later.</p>
          </div>
        </div>
        <div className="inline-flex items-center gap-2 rounded-full border-2 border-black bg-white px-3 py-1.5 text-xs font-bold text-black">
          <Radio className="h-4 w-4" />
          {connected ? 'Online' : 'Connecting...'}
        </div>
      </div>

      {statusBanner && (
        <div className="rounded-2xl border-2 border-black bg-white p-4 text-sm font-bold text-black">
          {statusBanner}
        </div>
      )}

      {junctionAlert && (
        <div className="rounded-2xl border-2 border-black bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-black text-[#7f1d1d]">Busy junction ahead: {junctionAlert.junction}</div>
            <button
              type="button"
              onClick={() => speakAlert(junctionAlert.advisory, true)}
              className="inline-flex items-center gap-1 rounded-full border-2 border-black bg-black px-3 py-1.5 text-xs font-bold text-white"
            >
              <Volume2 className="h-4 w-4" /> Read Aloud
            </button>
          </div>
          <p className="mt-2 text-sm text-black">Go slow. Keep your lights on. Give people room.</p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-2xl border-2 border-black bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-black">Fog Near You</h2>
            <select value={corridorId} onChange={(e) => setCorridorId(e.target.value)} className="rounded-full border-2 border-black bg-white px-3 py-1.5 text-xs font-bold">
              <option value="GKP-NDLS-NH27">NH-27 · Gorakhpur to Lucknow</option>
              <option value="YAMUNA-NH44-MANALI">NH-44 · towards Manali</option>
            </select>
          </div>

          <button
            type="button"
            onClick={reportBlackSpotHazard}
            className="w-full rounded-full border-2 border-black bg-black px-4 py-3 font-bold text-white hover:opacity-85"
          >
            Tell Others About Fog
          </button>

          <div className="space-y-2">
            {hazards.length === 0 && <p className="text-sm text-black/70">No fog reports right now.</p>}
            {hazards.map((h) => (
              <div key={h.hazardId} className="rounded-xl border-2 border-black bg-white p-3 text-sm text-black">
                <div className="flex items-center justify-between font-bold">
                  <span className="text-[#7f1d1d]">Dense fog</span>
                  <span>Allow extra time</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border-2 border-black bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-xl font-black"><Truck className="h-5 w-5" /> Your Rides</h2>
            <button
              type="button"
              onClick={autoShiftSlots}
              className="inline-flex items-center gap-1 rounded-full border-2 border-black bg-black px-3 py-2 text-xs font-bold text-white"
            >
              <Clock className="h-3.5 w-3.5" /> Move My Time Later
            </button>
          </div>

          <div className="space-y-3">
            {userOrders.length === 0 ? (
              <p className="text-sm text-black/70">Rent something in Wear &amp; Pass On to see your rider here.</p>
            ) : (
              userOrders.map((ord) => (
                <div key={ord.orderId} className="space-y-2 rounded-xl border-2 border-black bg-white p-3 text-sm text-black">
                  <div className="flex items-center justify-between font-bold">
                    <span>{simpleStatus(ord.status)}</span>
                    <span>{ord.deliverySlot.locationName}</span>
                  </div>
                  {ord.status === 'AWAITING_DISPATCH' && (
                    <button
                      type="button"
                      onClick={() => triggerLocalRerouteBridge(ord)}
                      className="rounded-full border-2 border-black bg-black px-3 py-1.5 text-xs font-bold text-white"
                    >
                      Send Rider Here
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="border-t-2 border-black pt-3">
            <div className="text-xs font-bold text-black/70">Waiting nearby:</div>
            {awaitingZoneOrders.length === 0 && <p className="mt-1 text-xs text-black/70">No one nearby yet.</p>}
            {awaitingZoneOrders.map((a) => (
              <div key={a.orderId} className="mt-1 text-xs font-bold">• {a.deliverySlot.locationName}</div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
