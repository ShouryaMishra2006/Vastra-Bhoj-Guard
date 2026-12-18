'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  AlertTriangle,
  Eye,
  HeartHandshake,
  LifeBuoy,
  PhoneCall,
  Recycle,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useSeniorMode } from '@/hooks/useSeniorMode';
import { useSpeechAlerts } from '@/hooks/useSpeechAlerts';

const NAV_LINKS = [
  { href: '/', label: 'BhojGuard & Home', icon: ShieldCheck },
  { href: '/concierge', label: 'Packing Guide', icon: Sparkles },
  { href: '/catalog', label: 'Winter Gear', icon: ShoppingBag },
  { href: '/circular', label: 'Wear & Pass-It-On', icon: Recycle },
  { href: '/fog-mode', label: 'Fog & Highway Safety', icon: AlertTriangle },
  { href: '/family', label: 'Family Groups', icon: Users },
  { href: '/auth', label: 'Sign In', icon: HeartHandshake },
];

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
        className="sticky top-0 z-30 border-b px-4 py-3"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-color)',
        }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-amber-800 text-amber-50 shadow-sm">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <div className="font-display text-lg font-bold leading-tight">Vastra-Bhoj-Guard</div>
              <div className="text-xs opacity-75">Festive Food Safety • Circular Winter Wear • Fog Protection</div>
            </div>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleSeniorMode}
              aria-pressed={seniorMode}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                seniorMode
                  ? 'border-black bg-amber-300 text-black'
                  : 'border-stone-300 bg-stone-100 text-stone-900 hover:bg-stone-200'
              }`}
            >
              <Eye className="h-4 w-4" />
              {seniorMode ? 'Large Text & High Contrast: ON' : 'Large Text / High Contrast'}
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
              className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-stone-900 hover:bg-stone-100"
            >
              {audioEnabled ? <Volume2 className="h-4 w-4 text-amber-800" /> : <VolumeX className="h-4 w-4 text-stone-500" />}
              <span className="hidden sm:inline">{audioEnabled ? 'Voice Alerts ON' : 'Voice Muted'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSosOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border-2 border-red-900 bg-red-700 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-red-800"
            >
              <LifeBuoy className="h-4 w-4" />
              24/7 Support &amp; SOS
            </button>
          </div>
        </div>

        <nav className="mx-auto mt-3 flex max-w-7xl gap-1 overflow-x-auto pb-1">
          {NAV_LINKS.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                  active
                    ? 'bg-amber-800 text-white'
                    : 'text-stone-700 hover:bg-stone-100 hover:text-stone-950'
                }`}
              >
                <Icon className="h-4 w-4" />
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
          className="fixed inset-0 z-50 flex justify-end bg-black/60"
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
                  className="rounded-lg border p-2 hover:bg-stone-100"
                  aria-label="Close Support Drawer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="rounded-xl border-2 border-red-300 bg-red-50 p-4 text-red-950">
                <p className="font-bold">24/7 Winter Travel &amp; Food Safety Helpline</p>
                <p className="mt-1 text-sm">
                  Speak right away with a live coordinator for dense highway fog delays, senior assistance, hotel delivery changes, or urgent food-rescue pickups.
                </p>
                <a
                  href="tel:+911800112026"
                  className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-3 font-bold text-white hover:bg-red-800"
                >
                  <PhoneCall className="h-5 w-5" />
                  Call 24/7 Toll-Free: 1800-11-2026
                </a>
              </div>

              <div className="space-y-3 rounded-xl border p-4">
                <h3 className="font-bold">One-Tap Highway SOS &amp; Family Alert</h3>
                <p className="text-sm opacity-80">
                  Sends a temporary fog hazard alert to nearby travelers on your highway and notifies everyone in your family group immediately.
                </p>
                <label className="block text-sm font-semibold">
                  Highway / Route
                  <select
                    value={sosCorridor}
                    onChange={(e) => setSosCorridor(e.target.value)}
                    className="mt-1 w-full rounded-lg border px-3 py-2"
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
                  className="w-full rounded-xl border-2 border-black bg-amber-400 px-4 py-3 font-extrabold text-black hover:bg-amber-500 disabled:opacity-60"
                >
                  {sosSubmitting ? 'Sending SOS Alert...' : 'ONE-TAP SOS: Alert Family & Nearby Travelers'}
                </button>

                {sosStatus && (
                  <div className="rounded-lg border border-emerald-400 bg-emerald-50 p-3 text-sm font-semibold text-emerald-950">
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
