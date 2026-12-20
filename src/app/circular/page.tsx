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
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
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
  const [upgradingUnitId, setUpgradingUnitId] = useState<string | null>(null);
  const [upgradeSuccess, setUpgradeSuccess] = useState<{
    unitTitle: string;
    netPayableInr: number;
    pooledUnitId: string;
    cityZone: string;
  } | null>(null);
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
    setUploadingPhoto(true);
    setFeedback(null);
    setValuation(null);
    try {
      // Read local preview + base64 immediately so the garment thumbnail appears right away
      const resultStr = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => reject(new Error('Could not read the selected photo.'));
        reader.readAsDataURL(file);
      });
      if (resultStr) setPhotoPreviewUrl(resultStr);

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
      if (!res.ok || !data.uploadUrl) {
        throw new Error(data.error || 'Could not prepare upload URL.');
      }

      const putRes = await fetch(data.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type || 'image/jpeg' },
        body: file,
      });
      if (!putRes.ok) {
        throw new Error(
          `Private photo upload failed (${putRes.status}). Check your connection and try again.`,
        );
      }
      setS3ProofKey(data.objectKey);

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
          `Garment photo uploaded to private storage (${data.isMocked ? 'Local Dev' : 'Amazon S3'}) and verified.`,
        );
      }
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Could not upload garment photo. Please try again.',
      );
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function runValuation() {
    setUpgradeSuccess(null);
    setFeedback(null);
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
    } else {
      setFeedback(data.error || 'Could not calculate trade-in value.');
    }
  }

  async function executeUpgrade(unit: GearInventoryUnit) {
    if (upgradingUnitId) return;
    const score = inspection?.inspectionScore ?? 0.8;
    setUpgradingUnitId(unit.unitId);
    setUpgradeSuccess(null);
    setFeedback(null);
    try {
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
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const message = `Upgrade confirmed! Net payable: ₹${data.netPayableInr}. Your traded-in gear joined the ${String(unit.cityZone).replace('_', ' ')} circular pool (${data.pooledTradeInUnit.unitId}) at ₹${data.pooledTradeInUnit.currentRentalPriceInr}/trip.`;
        setFeedback(message);
        setUpgradeSuccess({
          unitTitle: unit.title,
          netPayableInr: data.netPayableInr,
          pooledUnitId: data.pooledTradeInUnit.unitId,
          cityZone: unit.cityZone,
        });
        setUpgradeOptions((prev) => prev.filter((opt) => opt.unit.unitId !== unit.unitId));
        await loadInventory(unit.cityZone as 'MANALI' | 'GORAKHPUR' | 'NEW_DELHI');
      } else {
        setFeedback(data.error || `Upgrade could not be completed (${res.status}). Please recalculate and try again.`);
        await loadInventory(unit.cityZone as 'MANALI' | 'GORAKHPUR' | 'NEW_DELHI');
      }
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Network error while completing upgrade. Please try again.',
      );
    } finally {
      setUpgradingUnitId(null);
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
      {/* Header with monochrome winter mountain texture */}
      <section className="relative overflow-hidden rounded-3xl bg-neutral-950 text-white shadow-lg animate-fade-up">
        <div
          aria-hidden="true"
          className="winter-photo pointer-events-none absolute inset-0 bg-cover bg-center opacity-35"
          style={{
            backgroundImage:
              'url("https://images.unsplash.com/photo-1517299321609-52687d1bc55a?auto=format&fit=crop&w=1600&q=80")',
          }}
        />
        <div className="relative p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <span className="font-grotesk inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/60 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-white backdrop-blur-sm">
                <Recycle className="h-3.5 w-3.5" />
                Circular Winter Wear · Hotel Pickup
              </span>
              <h1 className="font-display text-4xl font-bold tracking-tight text-white sm:text-5xl">
                Wear &amp; <span className="font-display-italic font-normal">Pass It On</span>
              </h1>
              <p className="max-w-2xl text-sm leading-relaxed text-neutral-200">
                Upload a photo of your winter coat for a transparent 5-point condition check and fair trade-in credit, or rent sanitized destination gear with ₹30–₹40 hotel return pickup before departure.
              </p>
            </div>

            <label className="font-grotesk text-xs font-semibold text-neutral-200">
              Destination City
              <select
                value={cityZone}
                onChange={(e) => setCityZone(e.target.value as 'MANALI' | 'GORAKHPUR' | 'NEW_DELHI')}
                className="mt-1 block rounded-full border border-white/25 bg-white px-4 py-2 text-xs font-semibold text-black focus:border-white focus:outline-none"
              >
                <option value="MANALI">Manali</option>
                <option value="GORAKHPUR">Gorakhpur</option>
                <option value="NEW_DELHI">New Delhi</option>
              </select>
            </label>
          </div>

          {feedback && (
            <div className="rounded-2xl border border-white/25 bg-white p-4 text-sm font-semibold text-black">
              {feedback}
            </div>
          )}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* 1. Auditable 5-Point Visual Inspection + Trade-In Estimator */}
        <section className="card-elevated space-y-5 rounded-3xl p-6 animate-fade-up stagger-1">
          <div>
            <h2 className="font-display text-xl font-bold text-black">
              1. Estimate Your Coat&apos;s Trade-In Value
            </h2>
            <p className="mt-1 text-xs text-neutral-600">
              Review five visible condition points to get a fair provisional credit, finalized at store drop-off.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-bold text-neutral-600">
              Fabric
              <select
                value={fabricType}
                onChange={(e) => setFabricType(e.target.value as typeof fabricType)}
                className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold text-black"
              >
                <option value="DOWN_800">Warm down</option>
                <option value="HARDSHELL_GORE">Raincoat</option>
                <option value="SYNTHETIC_PRIMALOFT">Warm synthetic</option>
                <option value="WOOL_MERINO">Wool</option>
                <option value="THERMAL_FLEECE">Fleece</option>
              </select>
            </label>
            <label className="text-xs font-bold text-neutral-600">
              How old (months)
              <input
                type="number"
                value={monthsUsed}
                min={0}
                max={60}
                onChange={(e) => setMonthsUsed(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold text-black"
              />
            </label>
            <label className="text-xs font-bold text-neutral-600">
              What it cost (₹)
              <input
                type="number"
                value={originalPriceInr}
                min={400}
                onChange={(e) => setOriginalPriceInr(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold text-black"
              />
            </label>
          </div>

          <label className="block text-xs font-bold text-neutral-600">
            Trips taken: {tripCount}
            <input
              type="range"
              min={1}
              max={25}
              value={tripCount}
              onChange={(e) => setTripCount(Number(e.target.value))}
              className="mt-1.5 w-full accent-black"
            />
          </label>

          {/* Private Photo Upload */}
          <div className="space-y-3">
            <label className="btn-press flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-neutral-400 bg-neutral-50 p-4 text-xs font-bold text-black hover:border-black">
              <Upload className="h-4 w-4" />
              {uploadingPhoto
                ? 'Uploading to private storage...'
                : s3ProofKey
                  ? `Uploaded: ${photoName || s3ProofKey}`
                  : 'Add A Garment Photo'}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handlePresignUpload(file);
                  e.target.value = '';
                }}
              />
            </label>

            {photoPreviewUrl && (
              <div className="flex items-center gap-3 rounded-2xl border border-neutral-200 bg-neutral-50 p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photoPreviewUrl}
                  alt={photoName || 'Uploaded winter garment'}
                  className="winter-photo h-16 w-16 rounded-xl object-cover border border-neutral-300 shrink-0"
                />
                <div className="min-w-0 text-xs">
                  <div className="truncate font-bold text-black">{photoName}</div>
                  <div className="font-mono-tech text-[11px] text-neutral-600">
                    Stored privately · Ready for trade-in check
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Auditable 5-Check Defect Checklist */}
          <div className="rounded-2xl border border-neutral-200 bg-white p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-black">
                <Eye className="h-3.5 w-3.5" /> Five Quick Checks
              </span>
              {inspection && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold text-white ${
                    inspection.conditionGrade === 'REJECTED_NON_GARMENT'
                      ? 'bg-neutral-900'
                      : 'bg-neutral-950'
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
                    className="accent-black"
                  />
                  <span className="font-medium text-black">{item.label}</span>
                </label>
              ))}
            </div>
            {inspection && <p className="text-[11px] font-medium text-neutral-600">{inspection.summary}</p>}
          </div>

          <button
            type="button"
            onClick={() => void runValuation()}
            className="w-full rounded-full bg-black px-5 py-3 text-sm font-bold text-white hover:opacity-80"
          >
            Calculate Fair Trade-In Credit
          </button>

          {valuation && (
            <div className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-neutral-950 px-3 py-1 text-xs font-extrabold text-white">
                  Provisional Trade-In Credit: ₹{valuation.degradedTradeInValueInr}
                </span>
                <span className="text-xs font-bold text-neutral-600">
                  Uncertainty: ±₹{Math.round(originalPriceInr * 0.04)} (Finalized at store check)
                </span>
              </div>
              <div className="text-xs text-black space-y-1">
                <div>
                  Expected wear: <strong>{(valuation.predictedDegradationRatio * 100).toFixed(1)}%</strong> · Protected Quality Floor Cap:{' '}
                  <strong>₹{valuation.floorPriceCapInr}</strong>
                </div>
                <div>
                  Wear it again for less: <strong>Cycle 0 ₹{valuation.cycleRentalPricesInr.cycle0}</strong> →{' '}
                  <strong>Cycle 1 ₹{valuation.cycleRentalPricesInr.cycle1}</strong> →{' '}
                  <strong>Cycle 2+ ₹{valuation.cycleRentalPricesInr.cycle2}</strong>
                </div>
              </div>

              {/* Expandable Technical Proof Drawer */}
              <details className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs">
                <summary className="cursor-pointer font-grotesk font-semibold text-black select-none">
                  Why this estimate? (3 nearest benchmark matches)
                </summary>
                <div className="mt-2.5 space-y-1.5 border-t border-neutral-200 pt-2 font-mono-tech text-[11px] text-neutral-700">
                  <div className="text-neutral-500">
                    Reference scale: ISO 12947 / Worn Wear / Decathlon circular tiers
                  </div>
                  {valuation.topMatches.map((m) => (
                    <div key={m.caseId} className="flex justify-between gap-2 text-black">
                      <span>{m.caseId}</span>
                      <span>
                        Match {(m.similarity * 100).toFixed(0)}% · Wear{' '}
                        {(m.observedDegradationRatio * 100).toFixed(1)}%
                      </span>
                    </div>
                  ))}
                </div>
              </details>

              {upgradeSuccess && (
                <div className="flex items-start gap-2.5 rounded-xl border-2 border-black bg-black p-3.5 text-xs text-white">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <div className="space-y-0.5">
                    <div className="font-extrabold">
                      Upgrade confirmed · {upgradeSuccess.unitTitle} reserved
                    </div>
                    <div className="text-neutral-200">
                      You paid only ₹{upgradeSuccess.netPayableInr} difference. Your traded-in coat joined the{' '}
                      {upgradeSuccess.cityZone.replace('_', ' ')} circular pool as{' '}
                      <span className="font-mono-tech">{upgradeSuccess.pooledUnitId}</span>.
                    </div>
                  </div>
                </div>
              )}

              {feedback && !upgradeSuccess && (
                <div className="rounded-xl border border-neutral-300 bg-neutral-50 p-3 text-xs font-semibold text-black">
                  {feedback}
                </div>
              )}

              <div className="space-y-2 pt-1">
                <div className="text-xs font-extrabold uppercase tracking-wider text-neutral-600">
                  Upgrade Eligibility (Item Price Must Be ≥ ₹{valuation.degradedTradeInValueInr})
                </div>
                {upgradeOptions.length === 0 && (
                  <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-600">
                    No upgrade units available in this city right now. Check back soon or switch cities.
                  </div>
                )}
                {upgradeOptions.map(({ unit, upgradeCheck }) => (
                  <div
                    key={unit.unitId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-white p-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-black">
                        {unit.title} (Price ₹{unit.originalPriceInr})
                      </div>
                      <div
                        className={`font-semibold ${
                          upgradeCheck.allowed ? 'text-black' : 'text-neutral-700'
                        }`}
                      >
                        {upgradeCheck.allowed
                          ? `Eligible — Pay only ₹${upgradeCheck.netPayableInr} difference`
                          : upgradeCheck.reason}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!upgradeCheck.allowed || upgradingUnitId !== null}
                      onClick={() => void executeUpgrade(unit)}
                      className="inline-flex items-center gap-1 rounded-full bg-black px-3.5 py-1.5 font-bold text-white disabled:bg-neutral-300"
                    >
                      {upgradingUnitId === unit.unitId
                        ? 'Upgrading...'
                        : upgradeCheck.allowed
                          ? 'Upgrade'
                          : 'Not eligible'}{' '}
                      {upgradingUnitId !== unit.unitId && <ArrowUpRight className="h-3.5 w-3.5" />}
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
            <h2 className="text-xl font-extrabold text-black">
              2. {cityZone.replace('_', ' ')} Circular Rentals &amp; Hotel Return
            </h2>
            <p className="mt-1 text-xs text-neutral-600">
              Reserve sanitized gear for your trip. Schedule hotel pickup before leaving for a flat ₹30–₹40 sanitization fee (deposit simulation — no real card charged).
            </p>
          </div>

          <div className="space-y-3">
            {units.length === 0 ? (
              <div className="rounded-2xl border border-neutral-200 bg-white p-4 text-xs text-neutral-600">
                All circular units in {cityZone.replace('_', ' ')} are currently rented out. Switch cities or check back soon.
              </div>
            ) : (
              units.map((u) => (
                <div
                  key={u.unitId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-4"
                >
                  <div>
                    <div className="font-extrabold text-black text-sm">{u.title}</div>
                    <div className="text-xs text-neutral-600">
                      Cycle {u.cycleCount} · Checked quality ₹{u.floorPriceCapInr} · Hotel pickup ₹{u.sanitizationFeeInr}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void rentUnit(u)}
                    className="rounded-full bg-black px-4 py-2 text-xs font-bold text-white hover:opacity-80"
                  >
                    Rent ₹{u.currentRentalPriceInr}
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="border-t border-black pt-4 space-y-3">
            <h3 className="text-sm font-extrabold text-black">Your Active Circular Rentals</h3>
            {orders.length === 0 ? (
              <p className="text-xs text-black/60">No active rentals yet. Reserve a unit above to try the ₹30–₹40 hotel return flow.</p>
            ) : (
              orders.map((ord) => (
                <div
                  key={ord.orderId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-neutral-200 bg-white p-3.5 text-xs"
                >
                  <div>
                    <div className="font-bold text-black">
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
                      className="inline-flex items-center gap-1 rounded-full bg-neutral-950 px-3.5 py-1.5 font-bold text-white hover:opacity-90"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Return at Hotel (-₹{ord.sanitizationFeeInr})
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-bold text-black">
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
