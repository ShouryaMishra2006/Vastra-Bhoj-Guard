'use client';

import React, { useEffect, useState } from 'react';
import { ArrowUpRight, CheckCircle2, Eye, Recycle, ShieldAlert, Upload } from 'lucide-react';
import type { ActiveZoneOrder, GearInventoryUnit } from '@/server/domain/types';
import type { CbrValuationResult, UpgradeCheckResult } from '@/server/engines/cbr-degradation';
import type { PhotoInspectionResult, VisualDefectChecklist } from '@/server/engines/vision-inspection';

export default function CircularPage() {
  const [cityZone, setCityZone] = useState<'MANALI' | 'GORAKHPUR' | 'NEW_DELHI'>('MANALI');
  const [units, setUnits] = useState<GearInventoryUnit[]>([]);
  const [orders, setOrders] = useState<ActiveZoneOrder[]>([]);
  const [fabricType, setFabricType] = useState<
    'DOWN_800' | 'HARDSHELL_GORE' | 'SYNTHETIC_PRIMALOFT' | 'WOOL_MERINO' | 'THERMAL_FLEECE'
  >('DOWN_800');
  const [monthsUsed, setMonthsUsed] = useState(14);
  const [tripCount, setTripCount] = useState(6);
  const [originalPriceInr, setOriginalPriceInr] = useState(2600);
  const [s3ProofKey, setS3ProofKey] = useState<string | null>(null);
  const [photoName, setPhotoName] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<VisualDefectChecklist>({
    garmentVerified: true,
    seamOrFabricTear: false,
    stainOrDiscoloration: false,
    pillingOrLoftFlattening: true,
    zipperOrClosureDamage: false,
  });
  const [inspection, setInspection] = useState<PhotoInspectionResult | null>(null);
  const [valuation, setValuation] = useState<CbrValuationResult | null>(null);
  const [upgradeOptions, setUpgradeOptions] = useState<
    Array<{ unit: GearInventoryUnit; upgradeCheck: UpgradeCheckResult }>
  >([]);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function loadInventory(zone = cityZone) {
    const res = await fetch(`/api/circular?cityZone=${zone}`);
    const data = await res.json();
    setUnits(data.availableUnits ?? []);
    setOrders(data.userOrders ?? []);
  }

  useEffect(() => {
    void loadInventory(cityZone);
  }, [cityZone]);

  async function inspectPhotoChecklist(
    nextChecklist: VisualDefectChecklist,
    opts?: { filename?: string; imageBase64?: string; mediaType?: 'image/jpeg' | 'image/png' | 'image/webp' },
  ): Promise<PhotoInspectionResult | null> {
    const res = await fetch('/api/circular', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'INSPECT_PHOTO',
        filename: opts?.filename ?? photoName ?? undefined,
        imageBase64: opts?.imageBase64,
        mediaType: opts?.mediaType,
        checklist: nextChecklist,
      }),
    });
    const data = await res.json();
    if (res.ok && data.inspection) {
      setInspection(data.inspection);
      return data.inspection as PhotoInspectionResult;
    }
    return null;
  }

  async function handlePresignUpload(file: File) {
    setPhotoName(file.name);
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

      // Read base64 for Bedrock Vision inspection (when AWS enabled)
      const reader = new FileReader();
      reader.onload = async () => {
        const resultStr = typeof reader.result === 'string' ? reader.result : '';
        const base64 = resultStr.includes(',') ? resultStr.split(',')[1] : undefined;
        const mediaType =
          file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';
        const insp = await inspectPhotoChecklist(checklist, {
          filename: file.name,
          imageBase64: base64,
          mediaType,
        });
        if (insp?.conditionGrade === 'REJECTED_NON_GARMENT') {
          setFeedback(insp.summary);
        } else {
          setFeedback(
            `Proof photo uploaded privately (${data.isMocked ? 'Local Dev Storage' : 'Private Amazon S3'}) and inspected.`,
          );
        }
      };
      reader.readAsDataURL(file);
    }
  }

  async function runValuation() {
    const insp = inspection ?? (await inspectPhotoChecklist(checklist));
    if (!insp || insp.conditionGrade === 'REJECTED_NON_GARMENT') {
      setFeedback(insp?.summary || 'Please verify a real winter garment photo before requesting trade-in credit.');
      setValuation(null);
      return;
    }

    const res = await fetch('/api/circular', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'EVALUATE_CBR',
        fabricType,
        monthsUsed,
        tripCount,
        climateProfile: cityZone === 'MANALI' ? 'SUBZERO_FOG_WINDY' : 'MILD_WINTER_DRY',
        s3ProofInspectionScore: insp.inspectionScore,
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
    const score = inspection?.inspectionScore ?? 0.8;
    const res = await fetch('/api/circular', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'EXECUTE_TRADE_IN_UPGRADE',
        cityZone: unit.cityZone,
        oldGearTitle: `Used ${fabricType.replace('_', ' ')} Winter Gear`,
        oldGearFabricType: fabricType,
        monthsUsed,
        tripCount,
        climateProfile: cityZone === 'MANALI' ? 'SUBZERO_FOG_WINDY' : 'MILD_WINTER_DRY',
        s3ProofInspectionScore: score,
        oldGearOriginalPriceInr: originalPriceInr,
        targetSkuId: unit.skuId,
        targetUnitId: unit.unitId,
        targetCycleCount: unit.cycleCount,
        targetExpectedVersion: unit.version,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setFeedback(
        `Upgrade confirmed! Net payable: ₹${data.netPayableInr}. Your traded-in gear has joined the local circular pool (${data.pooledTradeInUnit.unitId}) at ₹${data.pooledTradeInUnit.currentRentalPriceInr}/trip.`,
      );
      await loadInventory(cityZone);
    } else {
      setFeedback(data.error || 'Upgrade could not be completed.');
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
        locationName: `${cityZone.replace('_', ' ')} Partner Hotel Desk`,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setFeedback(
        `Reserved ${unit.unitId}. Order ${data.order.orderId} is scheduled for hotel delivery at your destination.`,
      );
      await loadInventory(cityZone);
    } else {
      setFeedback(data.error || 'Rental failed.');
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
        retainInspectionScore: 0.84,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setFeedback(
        `Return complete! ₹${data.settlement.sanitizationFeeInr} hotel pickup & sanitization fee deducted, ₹${data.settlement.refundAmountInr} deposit refunded. Item stepped down to Cycle ${data.settlement.nextCycleCount} (₹${data.settlement.nextCycleRentalPriceInr}) for the next traveler.`,
      );
      await loadInventory(cityZone);
    } else {
      setFeedback(data.error || 'Return failed.');
    }
  }

  const toggleFlag = async (key: keyof VisualDefectChecklist) => {
    const next = { ...checklist, [key]: !checklist[key] };
    setChecklist(next);
    await inspectPhotoChecklist(next);
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <section className="rounded-3xl border border-neutral-200 bg-white p-6 sm:p-8 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-[#f7f6f2] px-3 py-1 text-xs font-semibold text-neutral-700">
              <Recycle className="h-3.5 w-3.5 text-[#14532d]" />
              90-Case Calibrated Benchmark · LOOCV MAE 3.3% (98.9% within ±10%)
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight text-neutral-950 sm:text-4xl">
              Circular Wear, Upgrade &amp; Pass-It-On
            </h1>
            <p className="max-w-2xl text-sm text-neutral-600">
              Upload a photo of your existing winter coat for an auditable 5-point visual check and provisional trade-in credit (finalized at store inspection), or rent sanitized destination gear and schedule a ₹30–₹40 hotel return pickup before departure.
            </p>
          </div>

          <label className="text-xs font-bold text-neutral-600">
            City Pool
            <select
              value={cityZone}
              onChange={(e) => setCityZone(e.target.value as 'MANALI' | 'GORAKHPUR' | 'NEW_DELHI')}
              className="mt-1 block rounded-full border border-neutral-300 bg-[#f7f6f2] px-4 py-2 text-xs font-bold text-neutral-950"
            >
              <option value="MANALI">Manali</option>
              <option value="GORAKHPUR">Gorakhpur</option>
              <option value="NEW_DELHI">New Delhi</option>
            </select>
          </label>
        </div>

        {feedback && (
          <div className="rounded-2xl border border-neutral-200 bg-[#f7f6f2] p-4 text-sm font-bold text-[#14532d]">
            {feedback}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* 1. Auditable 5-Point Visual Inspection + Trade-In Estimator */}
        <section className="space-y-5 rounded-3xl border border-neutral-200 bg-white p-6 shadow-sm">
          <div>
            <h2 className="text-xl font-extrabold text-neutral-950">
              1. Trade-In Credit Estimator &amp; Photo Verification
            </h2>
            <p className="mt-1 text-xs text-neutral-600">
              Vision inspects 5 observable garment conditions; deterministic code computes your provisional credit from the 3 closest benchmark cases.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-bold text-neutral-600">
              Fabric Type
              <select
                value={fabricType}
                onChange={(e) => setFabricType(e.target.value as typeof fabricType)}
                className="mt-1 w-full rounded-xl border border-neutral-300 bg-[#f7f6f2] px-3 py-2 text-sm font-semibold text-neutral-950"
              >
                <option value="DOWN_800">800-Fill Down</option>
                <option value="HARDSHELL_GORE">Waterproof Hardshell</option>
                <option value="SYNTHETIC_PRIMALOFT">Synthetic Insulated</option>
                <option value="WOOL_MERINO">Merino Wool</option>
                <option value="THERMAL_FLEECE">Thermal Fleece</option>
              </select>
            </label>
            <label className="text-xs font-bold text-neutral-600">
              Months Used
              <input
                type="number"
                value={monthsUsed}
                min={0}
                max={60}
                onChange={(e) => setMonthsUsed(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-neutral-300 bg-[#f7f6f2] px-3 py-2 text-sm font-semibold text-neutral-950"
              />
            </label>
            <label className="text-xs font-bold text-neutral-600">
              Original Price (₹)
              <input
                type="number"
                value={originalPriceInr}
                min={400}
                onChange={(e) => setOriginalPriceInr(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-neutral-300 bg-[#f7f6f2] px-3 py-2 text-sm font-semibold text-neutral-950"
              />
            </label>
          </div>

          <label className="block text-xs font-bold text-neutral-600">
            Number of Winter Trips: {tripCount}
            <input
              type="range"
              min={1}
              max={25}
              value={tripCount}
              onChange={(e) => setTripCount(Number(e.target.value))}
              className="mt-1.5 w-full accent-neutral-950"
            />
          </label>

          {/* Private Photo Upload */}
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-neutral-300 bg-[#f7f6f2] p-4 text-xs font-bold text-neutral-800 hover:border-neutral-950">
            <Upload className="h-4 w-4" />
            {s3ProofKey ? `Uploaded: ${photoName || s3ProofKey}` : 'Upload Garment Proof Photo (Private Storage)'}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handlePresignUpload(file);
              }}
            />
          </label>

          {/* Auditable 5-Check Defect Checklist */}
          <div className="rounded-2xl border border-neutral-200 bg-[#f7f6f2] p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-neutral-950">
                <Eye className="h-3.5 w-3.5" /> 5-Point Visual Inspection Checklist
              </span>
              {inspection && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold text-white ${
                    inspection.conditionGrade === 'REJECTED_NON_GARMENT'
                      ? 'bg-[#7f1d1d]'
                      : 'bg-[#14532d]'
                  }`}
                >
                  {inspection.conditionGrade.replace(/_/g, ' ')} ({Math.round(inspection.inspectionScore * 100)}%)
                </span>
              )}
            </div>

            <div className="grid gap-1.5 sm:grid-cols-2 text-xs">
              {(
                [
                  { key: 'garmentVerified', label: 'Garment clearly verified in photo' },
                  { key: 'seamOrFabricTear', label: 'Visible seam / fabric tear (-32%)' },
                  { key: 'zipperOrClosureDamage', label: 'Zipper / snap damage (-22%)' },
                  { key: 'stainOrDiscoloration', label: 'Visible stain / mark (-16%)' },
                  { key: 'pillingOrLoftFlattening', label: 'Light pilling / loft flattening (-14%)' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 py-2 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={checklist[item.key]}
                    onChange={() => void toggleFlag(item.key)}
                    className="accent-neutral-950"
                  />
                  <span className="font-medium text-neutral-800">{item.label}</span>
                </label>
              ))}
            </div>
            {inspection && <p className="text-[11px] font-medium text-neutral-600">{inspection.summary}</p>}
          </div>

          <button
            type="button"
            onClick={() => void runValuation()}
            className="w-full rounded-full bg-neutral-950 px-5 py-3 text-sm font-bold text-white hover:bg-neutral-800"
          >
            Calculate Fair Trade-In Credit
          </button>

          {valuation && (
            <div className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-[#14532d] px-3 py-1 text-xs font-extrabold text-white">
                  Provisional Trade-In Credit: ₹{valuation.degradedTradeInValueInr}
                </span>
                <span className="text-xs font-bold text-neutral-600">
                  Uncertainty: ±₹{Math.round(originalPriceInr * 0.04)} (Finalized at store check)
                </span>
              </div>
              <div className="text-xs text-neutral-700 space-y-1">
                <div>
                  Expected wear: <strong>{(valuation.predictedDegradationRatio * 100).toFixed(1)}%</strong> · Protected Quality Floor Cap:{' '}
                  <strong>₹{valuation.floorPriceCapInr}</strong>
                </div>
                <div>
                  Circular Step-Down Pricing: <strong>Cycle 0 ₹{valuation.cycleRentalPricesInr.cycle0}</strong> →{' '}
                  <strong>Cycle 1 ₹{valuation.cycleRentalPricesInr.cycle1}</strong> →{' '}
                  <strong>Cycle 2+ ₹{valuation.cycleRentalPricesInr.cycle2}</strong>
                </div>
              </div>

              {/* Nearest 3 Benchmark Cases for Full Auditability */}
              <div className="rounded-xl border border-neutral-200 bg-[#f7f6f2] p-3 text-[11px] space-y-1">
                <div className="font-bold text-neutral-800">
                  Grounded in 3 Nearest Benchmark Cases (ISO 12947 / Worn Wear / Decathlon Tiers):
                </div>
                {valuation.topMatches.map((m) => (
                  <div key={m.caseId} className="flex justify-between text-neutral-700">
                    <span>{m.caseId}</span>
                    <span>
                      Similarity {(m.similarity * 100).toFixed(0)}% · Observed Wear{' '}
                      {(m.observedDegradationRatio * 100).toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-2 pt-1">
                <div className="text-xs font-extrabold uppercase tracking-wider text-neutral-600">
                  Upgrade Eligibility (Item Price Must Be ≥ ₹{valuation.degradedTradeInValueInr})
                </div>
                {upgradeOptions.map(({ unit, upgradeCheck }) => (
                  <div
                    key={unit.unitId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-[#f7f6f2] p-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-neutral-950">
                        {unit.title} (Price ₹{unit.originalPriceInr})
                      </div>
                      <div
                        className={`font-semibold ${
                          upgradeCheck.allowed ? 'text-[#14532d]' : 'text-[#7f1d1d]'
                        }`}
                      >
                        {upgradeCheck.allowed
                          ? `Eligible — Pay only ₹${upgradeCheck.netPayableInr} difference`
                          : upgradeCheck.reason}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!upgradeCheck.allowed}
                      onClick={() => void executeUpgrade(unit)}
                      className="inline-flex items-center gap-1 rounded-full bg-neutral-950 px-3.5 py-1.5 font-bold text-white disabled:bg-neutral-300"
                    >
                      Upgrade <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 2. Destination Circular Rentals & Hotel Returns */}
        <section className="space-y-5 rounded-3xl border border-neutral-200 bg-white p-6 shadow-sm">
          <div>
            <h2 className="text-xl font-extrabold text-neutral-950">
              2. {cityZone.replace('_', ' ')} Circular Rentals &amp; Hotel Return
            </h2>
            <p className="mt-1 text-xs text-neutral-600">
              Reserve sanitized gear for your trip. Schedule hotel pickup before leaving for a flat ₹30–₹40 sanitization fee (deposit simulation — no real card charged).
            </p>
          </div>

          <div className="space-y-3">
            {units.length === 0 ? (
              <div className="rounded-2xl border border-neutral-200 bg-[#f7f6f2] p-4 text-xs text-neutral-600">
                All circular units in {cityZone.replace('_', ' ')} are currently rented out. Switch cities or check back soon.
              </div>
            ) : (
              units.map((u) => (
                <div
                  key={u.unitId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-[#f7f6f2] p-4"
                >
                  <div>
                    <div className="font-extrabold text-neutral-950 text-sm">{u.title}</div>
                    <div className="text-xs text-neutral-600">
                      Cycle {u.cycleCount} · Protected Quality Floor ₹{u.floorPriceCapInr} · Hotel Pickup &amp; Sanitization ₹{u.sanitizationFeeInr}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void rentUnit(u)}
                    className="rounded-full bg-neutral-950 px-4 py-2 text-xs font-bold text-white hover:bg-neutral-800"
                  >
                    Rent ₹{u.currentRentalPriceInr}
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="border-t border-neutral-200 pt-4 space-y-3">
            <h3 className="text-sm font-extrabold text-neutral-950">Your Active Circular Rentals</h3>
            {orders.length === 0 ? (
              <p className="text-xs text-neutral-500">No active rentals yet. Reserve a unit above to try the ₹30–₹40 hotel return flow.</p>
            ) : (
              orders.map((ord) => (
                <div
                  key={ord.orderId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-neutral-200 bg-[#f7f6f2] p-3.5 text-xs"
                >
                  <div>
                    <div className="font-bold text-neutral-950">
                      {ord.orderId} · {ord.unitId} ({ord.status.replace(/_/g, ' ')})
                    </div>
                    <div className="text-neutral-600">
                      Hotel: {ord.deliverySlot.locationName} · Paid ₹{ord.paidAmountInr}
                    </div>
                  </div>
                  {ord.status !== 'RETURNED_COMPLETED' ? (
                    <button
                      type="button"
                      onClick={() => void returnOrder(ord)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#14532d] px-3.5 py-1.5 font-bold text-white hover:opacity-90"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Return at Hotel (-₹{ord.sanitizationFeeInr})
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-bold text-[#14532d]">
                      <ShieldAlert className="h-3.5 w-3.5" /> Returned &amp; Retained
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
