'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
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
import { SnowmanGuide } from '@/components/ambient/SnowmanGuide';

const NAV_LINKS = [
  { href: '/', label: 'BhojGuard', icon: ShieldCheck },
  { href: '/circular', label: 'Wear & Pass On', icon: Recycle },
  { href: '/fog-mode', label: 'Fog Care', icon: Mountain },
  { href: '/concierge', label: 'Packing', icon: Compass },
  { href: '/catalog', label: 'Winter Gear', icon: ShoppingBag },
  { href: '/personal', label: 'My Space', icon: Briefcase },
  { href: '/family', label: 'Family', icon: Users },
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
          description: 'Traveler needs help in dense fog.',
          triggerSosFamilyAlert: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error('Could not send your message');
      const msg = 'Help is on the way. Your family has been told.';
      setSosStatus(msg);
      speakAlert(msg, true);
    } catch {
      setSosStatus('We could not send your message. Please call us.');
    } finally {
      setSosSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 border-b-2 border-black bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link href="/" className="flex items-center gap-2.5">
            <Image src="/bhojguard-logo.svg" alt="BhojGuard" width={36} height={42} />
            <span className="text-base font-black uppercase tracking-[0.14em] text-black">
              BhojGuard
            </span>
          </Link>

          <nav className="hidden lg:flex items-center gap-1">
            {PRIMARY_NAV_LINKS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-full px-3.5 py-1.5 text-sm font-bold transition ${
                    active ? 'bg-black text-white' : 'text-black hover:bg-black hover:text-white'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            <details className="relative">
              <summary className="cursor-pointer list-none rounded-full px-3.5 py-1.5 text-sm font-bold text-black transition hover:bg-black hover:text-white [&::-webkit-details-marker]:hidden">
                More ▾
              </summary>
              <div className="absolute right-0 z-40 mt-2 w-44 rounded-2xl border-2 border-black bg-white p-1.5">
                {SECONDARY_NAV_LINKS.map((item) => {
                  const active = pathname === item.href;
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold transition ${
                        active ? 'bg-black text-white' : 'text-black hover:bg-black hover:text-white'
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
              className={`inline-flex items-center gap-1.5 rounded-full border-2 border-black px-3 py-1.5 text-xs font-bold transition ${
                seniorMode ? 'bg-black text-white' : 'bg-white text-black hover:bg-black hover:text-white'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              {seniorMode ? 'Big Text: On' : 'Big Text'}
            </button>

            <button
              type="button"
              onClick={() => {
                toggleAudioEnabled();
                if (!audioEnabled) speakAlert('Sound is on.');
              }}
              aria-pressed={audioEnabled}
              className="inline-flex items-center gap-1.5 rounded-full border-2 border-black bg-white px-3 py-1.5 text-xs font-bold text-black hover:bg-black hover:text-white"
            >
              {audioEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{audioEnabled ? 'Sound On' : 'Sound Off'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSosOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-black px-4 py-2 text-xs font-bold text-white hover:opacity-80"
            >
              <LifeBuoy className="h-3.5 w-3.5" />
              Help
            </button>
          </div>
        </div>

        <nav className="mx-auto flex lg:hidden max-w-7xl gap-1 overflow-x-auto px-4 pb-2.5">
          {NAV_LINKS.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                  active ? 'bg-black text-white' : 'text-black hover:bg-black hover:text-white'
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
        <div role="dialog" aria-modal="true" aria-label="Help" className="fixed inset-0 z-50 flex justify-end bg-black/70">
          <div className="flex h-full w-full max-w-md flex-col justify-between overflow-y-auto border-l-2 border-black bg-white p-6">
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b-2 border-black pb-3">
                <div className="flex items-center gap-2">
                  <LifeBuoy className="h-6 w-6" />
                  <h2 className="font-display text-xl font-black">We Are Here To Help</h2>
                </div>
                <button type="button" onClick={() => setSosOpen(false)} className="rounded-full border-2 border-black p-2" aria-label="Close help">
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex items-center gap-4 rounded-2xl border-2 border-black p-4">
                <SnowmanGuide mood="help" className="h-20 w-20 shrink-0" />
                <div>
                  <p className="font-black">Talk to a real person</p>
                  <p className="mt-1 text-sm">Any hour. For fog, food, or a ride.</p>
                  <a href="tel:+911800112026" className="mt-3 inline-flex items-center gap-2 rounded-full bg-black px-4 py-2 text-sm font-bold text-white">
                    <PhoneCall className="h-4 w-4" /> Call 1800-11-2026
                  </a>
                </div>
              </div>

              <div className="space-y-3 rounded-2xl border-2 border-black p-4">
                <h3 className="font-black">Need help on the road?</h3>
                <p className="text-sm">Press once. We will tell your family and nearby travellers.</p>
                <label className="block text-sm font-bold">
                  Your road
                  <select
                    value={sosCorridor}
                    onChange={(e) => setSosCorridor(e.target.value)}
                    className="mt-1 w-full rounded-xl border-2 border-black bg-white px-3 py-2"
                  >
                    <option value="GKP-NDLS-NH27">NH-27 · Gorakhpur to Lucknow</option>
                    <option value="YAMUNA-NH44-MANALI">NH-44 · towards Manali</option>
                    <option value="NDLS-JCT-APPROACH">Delhi ring road</option>
                  </select>
                </label>
                <button
                  type="button"
                  disabled={sosSubmitting}
                  onClick={triggerOneTapSos}
                  className="w-full rounded-full bg-black px-4 py-3 font-bold text-white disabled:opacity-60"
                >
                  {sosSubmitting ? 'Sending...' : 'Ask For Help'}
                </button>
                {sosStatus && <p className="rounded-xl border-2 border-black p-3 text-sm font-bold">{sosStatus}</p>}
              </div>
            </div>

            <div className="mt-6 border-t-2 border-black pt-4 text-xs">
              Big Text makes everything easier to read. Sound reads alerts out loud.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
