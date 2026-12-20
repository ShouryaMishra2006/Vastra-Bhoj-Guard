'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Briefcase,
  ChevronDown,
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
  { href: '/', label: 'Food Safety', icon: ShieldCheck },
  { href: '/circular', label: 'Wear & Pass On', icon: Recycle },
  { href: '/fog-mode', label: 'Fog Care', icon: Mountain },
  { href: '/concierge', label: 'Packing Guide', icon: Compass },
  { href: '/catalog', label: 'Winter Gear', icon: ShoppingBag },
  { href: '/personal', label: 'My Trips', icon: Briefcase },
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
          description: 'One-tap traveler SOS: dense fog or roadside assistance needed.',
          triggerSosFamilyAlert: true,
        }),
      });
      await res.json();
      if (!res.ok) throw new Error('Could not send your alert');
      const msg = 'SOS alert sent. Your family group and our 24/7 support desk have been notified.';
      setSosStatus(msg);
      speakAlert(msg, true);
    } catch {
      setSosStatus('We could not send your alert right now. Please call the helpline directly.');
    } finally {
      setSosSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <Link href="/" className="flex items-center gap-2.5 group">
            <Image
              src="/bhojguard-logo.svg"
              alt="Vastra-Bhoj-Guard"
              width={32}
              height={37}
              className="transition-transform duration-200 group-hover:scale-105"
            />
            <div className="flex flex-col leading-none">
              <span className="text-sm font-extrabold uppercase tracking-[0.14em] text-neutral-950">
                Vastra-Bhoj-Guard
              </span>
              <span className="mt-0.5 text-[10px] font-medium tracking-wide text-neutral-500">
                Winter Food · Warm Wear · Fog Care
              </span>
            </div>
          </Link>

          <nav className="hidden lg:flex items-center gap-1" aria-label="Main navigation">
            {PRIMARY_NAV_LINKS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`btn-press rounded-full px-3.5 py-1.5 text-sm font-semibold ${
                    active
                      ? 'bg-neutral-950 text-white'
                      : 'text-neutral-700 hover:bg-neutral-100 hover:text-black'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            <details className="relative">
              <summary className="btn-press inline-flex cursor-pointer list-none items-center gap-1 rounded-full px-3.5 py-1.5 text-sm font-semibold text-neutral-700 hover:bg-neutral-100 hover:text-black [&::-webkit-details-marker]:hidden">
                More
                <ChevronDown className="h-3.5 w-3.5" />
              </summary>
              <div className="absolute right-0 z-40 mt-2 w-48 rounded-2xl border border-neutral-200 bg-white p-1.5 shadow-lg">
                {SECONDARY_NAV_LINKS.map((item) => {
                  const active = pathname === item.href;
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                        active
                          ? 'bg-neutral-950 text-white'
                          : 'text-neutral-700 hover:bg-neutral-100 hover:text-black'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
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
              className={`btn-press inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                seniorMode
                  ? 'border-black bg-black text-white'
                  : 'border-neutral-300 bg-white text-neutral-800 hover:border-black hover:text-black'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              {seniorMode ? 'Big Text: On' : 'Big Text'}
            </button>

            <button
              type="button"
              onClick={() => {
                toggleAudioEnabled();
                if (!audioEnabled) speakAlert('Voice alerts are now on.');
              }}
              aria-pressed={audioEnabled}
              className="btn-press inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-800 hover:border-black hover:text-black"
            >
              {audioEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{audioEnabled ? 'Sound On' : 'Sound Off'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSosOpen(true)}
              className="btn-press inline-flex items-center gap-1.5 rounded-full bg-neutral-950 px-4 py-1.5 text-xs font-semibold text-white hover:bg-neutral-800"
            >
              <LifeBuoy className="h-3.5 w-3.5" />
              SOS Help
            </button>
          </div>
        </div>

        <nav
          className="mx-auto flex lg:hidden max-w-7xl gap-1 overflow-x-auto px-4 pb-2.5"
          aria-label="Mobile navigation"
        >
          {NAV_LINKS.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-neutral-950 text-white'
                    : 'text-neutral-700 hover:bg-neutral-100 hover:text-black'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">{children}</main>

      {sosOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Traveler SOS and Help"
          className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs"
        >
          <div className="flex h-full w-full max-w-md flex-col justify-between overflow-y-auto border-l border-neutral-200 bg-white p-6 shadow-2xl animate-fade-up">
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-neutral-200 pb-4">
                <div className="flex items-center gap-2.5">
                  <LifeBuoy className="h-5 w-5 text-black" />
                  <h2 className="font-display text-xl font-bold text-black">24/7 Traveler Help</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSosOpen(false)}
                  className="btn-press rounded-full border border-neutral-300 p-2 text-neutral-700 hover:border-black hover:text-black"
                  aria-label="Close help panel"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="rounded-2xl border border-neutral-200 bg-neutral-50 p-5 space-y-3">
                <p className="text-sm font-bold text-black">Speak with our winter support desk</p>
                <p className="text-sm text-neutral-600">
                  Available day and night for dense highway fog, stranded rides, or urgent food-safety coordination.
                </p>
                <a
                  href="tel:+911800112026"
                  className="btn-press inline-flex items-center gap-2 rounded-full bg-neutral-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800"
                >
                  <PhoneCall className="h-4 w-4" /> Call 1800-11-2026
                </a>
              </div>

              <div className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-5">
                <h3 className="text-sm font-bold text-black">One-tap roadside fog SOS</h3>
                <p className="text-sm text-neutral-600">
                  Send an immediate low-visibility alert to your family group and warn nearby travelers on your highway.
                </p>
                <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-600">
                  Highway corridor
                  <select
                    value={sosCorridor}
                    onChange={(e) => setSosCorridor(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-sm font-medium text-black focus:border-black focus:outline-none"
                  >
                    <option value="GKP-NDLS-NH27">NH-27 · Gorakhpur to Lucknow</option>
                    <option value="YAMUNA-NH44-MANALI">NH-44 · Delhi towards Manali</option>
                    <option value="NDLS-JCT-APPROACH">New Delhi Ring Road Approach</option>
                  </select>
                </label>
                <button
                  type="button"
                  disabled={sosSubmitting}
                  onClick={triggerOneTapSos}
                  className="btn-press w-full rounded-full bg-neutral-950 px-4 py-3 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-60"
                >
                  {sosSubmitting ? 'Sending alert...' : 'Send SOS to Family & Corridor'}
                </button>
                {sosStatus && (
                  <p className="rounded-xl border border-neutral-300 bg-neutral-50 p-3 text-sm font-medium text-neutral-900">
                    {sosStatus}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-6 border-t border-neutral-200 pt-4 text-xs text-neutral-500">
              Tip: Turn on Big Text for larger buttons and readable high-contrast type, or Sound On for spoken alerts.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
