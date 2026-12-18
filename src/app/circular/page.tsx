'use client';

import React, { useEffect, useState } from 'react';
import { ArrowUpRight, CheckCircle2, Recycle, Upload } from 'lucide-react';
import type { ActiveZoneOrder, GearInventoryUnit } from '@/server/domain/types';
import type { CbrValuationResult, UpgradeCheckResult } from '@/server/engines/cbr-degradation';

export default function CircularPage() {
  const [units, setUnits] = useState<GearInventoryUnit[]>([]);
  const [orders, setOrders] = useState<ActiveZoneOrder[]>([]);
  const [fabricType, setFabricType] = useState<'DOWN_800' | 'HARDSHELL_GORE' | 'WOOL_MERINO' | 'THERMAL_FLEECE'>('DOWN_800');
  const [monthsUsed, setMonthsUsed] = useState(14);
  const [originalPriceInr, setOriginalPriceInr] = useState(2200);
  const [proofScore, setProofScore] = useState(0.76);
  const [s3ProofKey, setS3ProofKey] = useState<string | null>(null);
  const [valuation, setValuation] = useState<CbrValuationResult | null>(null);
  const [upgradeOptions, setUpgradeOptions] = useState<Array<{ unit: GearInventoryUnit; upgradeCheck: UpgradeCheckResult }>>([]);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function loadInventory() {
    const res = await fetch('/api/circular?cityZone=MANALI');
    const data = await res.json();
    setUnits(data.availableUnits ?? []);
    setOrders(data.userOrders ?? []);
  }

  useEffect(() => {
    loadInventory();
  }, []);

  async function handlePresignUpload(file: File) {
    const res = await fetch('/api/circular', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'PRESIGN_PROOF',
        filename: file.name,
        contentType: file.type || 'image/jpeg',
      }),
    });
    const data = await res.json();
    if (res.ok && data.uploadUrl) {
      await fetch(data.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type || 'image/jpeg' },
        body: file,
      });
      setS3ProofKey(data.objectKey);
      setFeedback(`Uploaded proof photo to ${data.isMocked ? 'Mock S3' : 'Amazon S3'}: ${data.objectKey}`);
    }
  }

  async function runCbrValuation() {
    const res = await fetch('/api/circular', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'EVALUATE_CBR',
        fabricType,
        monthsUsed,
        tripCount: 6,
        climateProfile: 'SUBZERO_FOG_WINDY',
        s3ProofInspectionScore: proofScore,
        originalPriceInr,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setValuation(data.valuation);
      setUpgradeOptions(data.upgradeOptions ?? []);
    }
  }

  async function executeUpgrade(unit: GearInventoryUnit) {
    const res = await fetch('/api/circular', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'EXECUTE_TRADE_IN_UPGRADE',
        cityZone: unit.cityZone,
        oldGearTitle: `Used ${fabricType} Winter Jacket`,
        oldGearFabricType: fabricType,
        monthsUsed,
        tripCount: 6,
        climateProfile: 'SUBZERO_FOG_WINDY',
        s3ProofInspectionScore: proofScore,
        oldGearOriginalPriceInr: originalPriceInr,
        targetSkuId: unit.skuId,
        targetUnitId: unit.unitId,
        targetCycleCount: unit.cycleCount,
        targetExpectedVersion: unit.version,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setFeedback(`Upgrade confirmed! Net payable: ₹${data.netPayableInr}. Your traded-in gear has joined the local circular pool (${data.pooledTradeInUnit.unitId}) at ₹${data.pooledTradeInUnit.currentRentalPriceInr}/trip.`);
      await loadInventory();
    } else {
      setFeedback(data.error || 'Upgrade failed');
    }
  }

  async function rentUnit(unit: GearInventoryUnit) {
    const res = await fetch('/api/circular', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'RENT_UNIT',
        cityZone: unit.cityZone,
        skuId: unit.skuId,
        unitId: unit.unitId,
        cycleCount: unit.cycleCount,
        expectedVersion: unit.version,
        locationName: 'Manali Mall Road Partner Hotel',
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setFeedback(`Reserved ${unit.unitId}. Order ${data.order.orderId} is scheduled for hotel delivery at your destination.`);
      await loadInventory();
    } else {
      setFeedback(data.error || 'Rental failed');
    }
  }

  async function returnOrder(order: ActiveZoneOrder) {
    const res = await fetch('/api/circular', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'COMPLETE_RETURN',
        cityZone: order.cityZone,
        skuId: order.skuId,
        unitId: order.unitId,
        currentCycleCount: 0,
        expectedUnitVersion: 2,
        orderId: order.orderId,
        expectedOrderVersion: order.version,
        category: 'OUTERWEAR',
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setFeedback(
        `Return complete! ₹${data.settlement.sanitizationFeeInr} hotel pickup & sanitization fee deducted, ₹${data.settlement.refundAmountInr} refunded. Item stepped down to Cycle ${data.settlement.nextCycleCount} (₹${data.settlement.nextCycleRentalPriceInr}) for the next traveler.`,
      );
      await loadInventory();
    } else {
      setFeedback(data.error || 'Return failed');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <Recycle className="h-6 w-6 text-emerald-700" />
          Circular &ldquo;Wear, Upgrade & Pass-It-On&rdquo; Economy
        </h1>
        <p className="text-sm opacity-80">
          Upload a quick photo of your existing winter wear for instant trade-in credit toward an upgrade, or rent sanitized destination gear and schedule a ₹30–₹40 hotel return pickup before you leave.
        </p>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-400 bg-emerald-50 p-3 text-sm font-semibold text-emerald-950">
          {feedback}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-2xl border p-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
          <h2 className="font-display text-lg font-bold">1. Trade-In Credit Estimator &amp; Photo Check</h2>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <label className="font-semibold">
              Fabric Type
              <select value={fabricType} onChange={(e) => setFabricType(e.target.value as typeof fabricType)} className="mt-1 w-full rounded-lg border px-2 py-2">
                <option value="DOWN_800">DOWN_800</option>
                <option value="HARDSHELL_GORE">HARDSHELL_GORE</option>
                <option value="WOOL_MERINO">WOOL_MERINO</option>
                <option value="THERMAL_FLEECE">THERMAL_FLEECE</option>
              </select>
            </label>
            <label className="font-semibold">
              Original Price (₹)
              <input type="number" value={originalPriceInr} onChange={(e) => setOriginalPriceInr(Number(e.target.value))} className="mt-1 w-full rounded-lg border px-2 py-2" />
            </label>
            <label className="font-semibold">
              Months Used
              <input type="number" value={monthsUsed} onChange={(e) => setMonthsUsed(Number(e.target.value))} className="mt-1 w-full rounded-lg border px-2 py-2" />
            </label>
            <label className="font-semibold">
              S3 Proof Score ({proofScore})
              <input type="range" min={0.2} max={0.98} step={0.02} value={proofScore} onChange={(e) => setProofScore(Number(e.target.value))} className="mt-3 w-full" />
            </label>
          </div>

          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 p-3 text-sm font-semibold hover:bg-slate-50">
            <Upload className="h-4 w-4" />
            {s3ProofKey ? `Proof Uploaded: ${s3ProofKey}` : 'Upload Gear Proof Photo (S3 Presigned URL)'}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handlePresignUpload(f);
              }}
            />
          </label>

          <button type="button" onClick={runCbrValuation} className="w-full rounded-xl bg-sky-700 px-4 py-3 font-bold text-white hover:bg-sky-800">
            Calculate Fair Trade-In Credit
          </button>

          {valuation && (
            <div className="space-y-2 rounded-xl border bg-slate-50 p-4 text-sm text-slate-900">
              <div className="font-bold">
                Degraded Trade-In Credit: ₹{valuation.degradedTradeInValueInr} (Floor Cap: ₹{valuation.floorPriceCapInr})
              </div>
              <div className="text-xs">
                Rental Step-Down Tiers: Cycle 0 ₹{valuation.cycleRentalPricesInr.cycle0} → Cycle 1 ₹{valuation.cycleRentalPricesInr.cycle1} → Cycle 2+ ₹{valuation.cycleRentalPricesInr.cycle2}
              </div>
              <div className="space-y-1 pt-2">
                <div className="text-xs font-bold uppercase text-slate-600">Strict Upgrade Rule Options:</div>
                {upgradeOptions.map(({ unit, upgradeCheck }) => (
                  <div key={unit.unitId} className="flex items-center justify-between rounded-lg border bg-white p-2 text-xs">
                    <div>
                      <div className="font-bold">{unit.title} (₹{unit.originalPriceInr})</div>
                      <div className={upgradeCheck.allowed ? 'text-emerald-700' : 'text-red-700'}>
                        {upgradeCheck.allowed ? `Pay net ₹${upgradeCheck.netPayableInr}` : upgradeCheck.reason}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!upgradeCheck.allowed}
                      onClick={() => executeUpgrade(unit)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 font-bold text-white disabled:opacity-40"
                    >
                      Upgrade <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-4 rounded-2xl border p-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
          <h2 className="font-display text-lg font-bold">2. Destination Circular Rentals</h2>
          <div className="space-y-3">
            {units.map((u) => (
              <div key={u.unitId} className="flex items-center justify-between rounded-xl border bg-slate-50 p-3 text-sm text-slate-900">
                <div>
                  <div className="font-bold">{u.title}</div>
                  <div className="text-xs opacity-75">
                    Cycle {u.cycleCount} • Protected Quality Floor ₹{u.floorPriceCapInr} • Hotel Pickup &amp; Sanitization ₹{u.sanitizationFeeInr}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => rentUnit(u)}
                  className="rounded-xl bg-amber-500 px-4 py-2 font-bold text-black hover:bg-amber-400"
                >
                  Rent ₹{u.currentRentalPriceInr}
                </button>
              </div>
            ))}
          </div>

          <h3 className="pt-2 text-base font-bold">Your Active Rentals & Hotel Return</h3>
          {orders.length === 0 ? (
            <p className="text-sm opacity-75">Rent an item above to test hotel pickup & ₹30–₹40 sanitization refund.</p>
          ) : (
            orders.map((ord) => (
              <div key={ord.orderId} className="rounded-xl border bg-emerald-50 p-3 text-sm text-emerald-950">
                <div className="flex items-center justify-between font-bold">
                  <span>{ord.orderId} ({ord.status})</span>
                  <span>Paid ₹{ord.paidAmountInr}</span>
                </div>
                <div className="mt-1 text-xs">Unit: {ord.unitId} • Rider: {ord.riderName} ({ord.riderPhone})</div>
                {ord.status === 'AWAITING_DISPATCH' && (
                  <button
                    type="button"
                    onClick={() => returnOrder(ord)}
                    className="mt-2 inline-flex items-center gap-1 rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Complete Hotel Return (Refund - ₹{ord.sanitizationFeeInr})
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
