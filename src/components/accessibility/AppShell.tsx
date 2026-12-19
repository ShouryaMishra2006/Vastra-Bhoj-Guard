'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  AlertTriangle,
  Briefcase,
  Compass,
  Eye,
  HeartHandshake,
  LifeBuoy,
  Mountain,
  PhoneCall,
  Recycle,
  ShieldCheck,
  ShoppingBag,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useSeniorMode } from '@/hooks/useSeniorMode';
import { useSpeechAlerts } from '@/hooks/useSpeechAlerts';

const NAV_LINKS = [
  { href: '/', label: 'BhojGuard', icon: ShieldCheck },
  { href: '/circular', label: 'Wear & Pass-It-On', icon: Recycle },
  { href: '/fog-mode', label: 'Fog Safety', icon: AlertTriangle },
  { href: '/concierge', label: 'Packing Guide', icon: Compass },
  { href: '/catalog', label: 'Winter Gear', icon: ShoppingBag },
  { href: '/personal', label: 'My Space', icon: Briefcase },
  { href: '/family', label: 'Family Groups', icon: Users },
  { href: '/auth', label: 'Sign In', icon: HeartHandshake },
];

const PRIMARY_NAV_LINKS = NAV_LINKS.slice(0, 4);
const SECONDARY_NAV_LINKS = NAV_LINKS.slice(4);

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { seniorMode, toggleSeniorMode, audioEnabled, toggleAudioEnabled } = useSeniorMode();
  const { speakAlert } = useSpeechAlerts();
  const [sosOpen, setSosOpen] = useState(false);
  const [sosCorridor, setSosCorridor] = useState('GKP-NDLS-NH27');
  const [sosStatus, setSosStatus] = useState<string | null>(null);
  const [sosSubmitting, setSosSubmitting] = useState(false);

  async function triggerOneTapSos() {
    setSosSubmitting(true);
    setSosStatus(null);
    try {
      const res = await fetch('/api/fog-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'REPORT_HAZARD',
          corridorId: sosCorridor,
          hazardType: 'DENSE_FOG_BLACKSPOT',
          visibilityMeters: 25,
          description: 'One-Tap Traveler SOS: Dense fog (< 50m visibility) or roadside assistance needed. Family Group notified.',
          triggerSosFamilyAlert: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not send SOS alert');
      const msg = `SOS alert sent for ${sosCorridor}. Your family group and our 24/7 support desk have been notified.`;
      setSosStatus(msg);
      speakAlert(msg, true);
    } catch (err) {
      setSosStatus(err instanceof Error ? err.message : 'Unable to send SOS alert right now.');
    } finally {
      setSosSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          backgroundColor: 'rgba(255, 255, 255, 0.92)',
          borderColor: 'var(--border-color)',
        }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-neutral-950 text-white">
              <Mountain className="h-4.5 w-4.5" />
            </span>
            <span className="text-base font-extrabold tracking-[0.14em] uppercase text-neutral-950">
              VASTRA BHOJ
            </span>
          </Link>

          <nav className="hidden lg:flex items-center gap-1">
            {PRIMARY_NAV_LINKS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
                    active
                      ? 'bg-neutral-950 text-white'
                      : 'text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            <details className="relative">
              <summary className="cursor-pointer list-none rounded-full px-3.5 py-1.5 text-sm font-medium text-neutral-700 transition hover:bg-neutral-100 hover:text-neutral-950 [&::-webkit-details-marker]:hidden">
                More ▾
              </summary>
              <div className="absolute right-0 z-40 mt-2 w-48 rounded-2xl border border-neutral-200 bg-white p-1.5 shadow-lg">
                {SECONDARY_NAV_LINKS.map((item) => {
                  const active = pathname === item.href;
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition ${
                        active
                          ? 'bg-neutral-950 text-white'
                          : 'text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </details>
          </nav>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleSeniorMode}
              aria-pressed={seniorMode}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                seniorMode
                  ? 'border-black bg-amber-300 text-black'
                  : 'border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-100'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              {seniorMode ? 'Large Text: ON' : 'Large Text'}
            </button>

            <button
              type="button"
              onClick={() => {
                toggleAudioEnabled();
                if (!audioEnabled) {
                  speakAlert('Spoken safety alerts are now turned on.');
                }
              }}
              aria-pressed={audioEnabled}
              className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-800 hover:bg-neutral-100"
            >
              {audioEnabled ? <Volume2 className="h-3.5 w-3.5 text-neutral-950" /> : <VolumeX className="h-3.5 w-3.5 text-neutral-500" />}
              <span className="hidden sm:inline">{audioEnabled ? 'Audio ON' : 'Muted'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSosOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-neutral-950 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-neutral-800"
            >
              <LifeBuoy className="h-3.5 w-3.5 text-red-400" />
              24/7 Support &amp; SOS
            </button>
          </div>
        </div>

        {/* Mobile / tablet compact nav */}
        <nav className="mx-auto flex lg:hidden max-w-7xl gap-1 overflow-x-auto px-4 pb-2.5">
          {NAV_LINKS.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-neutral-950 text-white'
                    : 'text-neutral-700 hover:bg-neutral-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">{children}</main>

      {sosOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="24/7 Human Support and SOS Drawer"
          className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs"
        >
          <div
            className="flex h-full w-full max-w-md flex-col justify-between border-l p-6 shadow-2xl overflow-y-auto"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-color)',
            }}
          >
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b pb-3">
                <div className="flex items-center gap-2">
                  <LifeBuoy className="h-6 w-6 text-red-700" />
                  <h2 className="font-display text-xl font-bold">24/7 Human Support &amp; SOS</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSosOpen(false)}
                  className="rounded-full border p-2 hover:bg-neutral-100"
                  aria-label="Close Support Drawer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-red-950">
                <p className="font-bold">24/7 Winter Travel &amp; Food Safety Helpline</p>
                <p className="mt-1 text-sm">
                  Speak right away with a live coordinator for dense highway fog delays, senior assistance, hotel delivery changes, or urgent food-rescue pickups.
                </p>
                <a
                  href="tel:+911800112026"
                  className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-neutral-950 px-4 py-3 font-bold text-white hover:bg-neutral-800"
                >
                  <PhoneCall className="h-5 w-5" />
                  Call 24/7 Toll-Free: 1800-11-2026
                </a>
              </div>

              <div className="space-y-3 rounded-2xl border p-4">
                <h3 className="font-bold">One-Tap Highway SOS &amp; Family Alert</h3>
                <p className="text-sm opacity-80">
                  Sends a temporary fog hazard alert to nearby travelers on your highway and notifies everyone in your family group immediately.
                </p>
                <label className="block text-sm font-semibold">
                  Highway / Route
                  <select
                    value={sosCorridor}
                    onChange={(e) => setSosCorridor(e.target.value)}
                    className="mt-1 w-full rounded-xl border px-3 py-2"
                  >
                    <option value="GKP-NDLS-NH27">NH-27 (Gorakhpur – Barabanki – Lucknow)</option>
                    <option value="YAMUNA-NH44-MANALI">Yamuna Expressway &amp; NH-44 toward Manali</option>
                    <option value="NDLS-JCT-APPROACH">New Delhi Ring &amp; NCR Approach</option>
                  </select>
                </label>

                <button
                  type="button"
                  disabled={sosSubmitting}
                  onClick={triggerOneTapSos}
                  className="w-full rounded-xl bg-red-700 px-4 py-3 font-bold text-white hover:bg-red-800 disabled:opacity-60"
                >
                  {sosSubmitting ? 'Sending SOS Alert...' : 'ONE-TAP SOS: Alert Family & Nearby Travelers'}
                </button>

                {sosStatus && (
                  <div className="rounded-xl border border-emerald-400 bg-emerald-50 p-3 text-sm font-semibold text-emerald-950">
                    {sosStatus}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-6 border-t pt-4 text-xs opacity-75">
              Large Text &amp; High Contrast Mode enlarges buttons and text for comfortable reading and enables spoken safety alerts.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
