import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Recycle,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Users,
} from 'lucide-react';

const MODULES = [
  {
    href: '/family',
    title: 'Multi-Family Groups',
    desc: 'Create & join multiple family groups simultaneously with bidirectional DynamoDB lookups and SQS async invites.',
    icon: Users,
    badge: 'Module 1',
  },
  {
    href: '/concierge',
    title: 'GraphRAG Voice Concierge',
    desc: 'Speak or type requests for destination weather-grounded clothing, accessories & joint-friendly nutrition bundles.',
    icon: Sparkles,
    badge: 'Module 2',
  },
  {
    href: '/catalog',
    title: 'Catalog & Sharded Search',
    desc: 'Browse climate-broad & city-popular winter gear with age-group GSIs, price filters & O(1) inverted keyword search.',
    icon: ShoppingBag,
    badge: 'Module 3',
  },
  {
    href: '/circular',
    title: 'Circular Wear, Upgrade & Return',
    desc: 'Upload S3 proof photos for CBR trade-in credit, enforce strict upgrade pricing, or rent & return for a ₹30–₹40 fee.',
    icon: Recycle,
    badge: 'Module 4',
  },
  {
    href: '/fog-mode',
    title: 'Real-Time Fog Mode & Re-Routing',
    desc: '< 50m black-spot WebSocket + voice alerts, junction stampede advisories, auto-shifting slots & atomic local re-routing.',
    icon: AlertTriangle,
    badge: 'Module 5',
  },
];

export default function HomePage() {
  return (
    <div className="space-y-8">
      <section className="rounded-3xl border bg-gradient-to-br from-sky-900 via-slate-900 to-slate-800 p-8 text-white shadow-lg">
        <div className="inline-flex items-center gap-2 rounded-full bg-amber-400/20 px-3 py-1 text-xs font-bold text-amber-300">
          <ShieldCheck className="h-4 w-4" />
          AWS-Native Serverless • Senior-Friendly • Zero-False-Alarm Fog Protection
        </div>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl">
          FogShield & Circular Winter Travel Concierge
        </h1>
        <p className="mt-3 max-w-3xl text-base text-slate-200">
          Navigate North Indian winter fog delays with six-factor corridor ETA predictions, voice-enabled GraphRAG packing & nutrition plans, and circular destination rentals that adapt automatically when your train is delayed.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/concierge"
            className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-3 font-bold text-slate-950 hover:bg-amber-300"
          >
            Ask Winter Gear Concierge
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/fog-mode"
            className="inline-flex items-center gap-2 rounded-xl border border-red-400/50 bg-red-600/80 px-5 py-3 font-semibold text-white hover:bg-red-600"
          >
            Open Live Fog Mode Radar
          </Link>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {MODULES.map((mod) => {
          const Icon = mod.icon;
          return (
            <Link
              key={mod.href}
              href={mod.href}
              className="group flex flex-col justify-between rounded-2xl border p-6 shadow-sm transition hover:border-sky-600 hover:shadow-md"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-color)',
              }}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-sky-100 text-sky-800">
                    <Icon className="h-6 w-6" />
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                    {mod.badge}
                  </span>
                </div>
                <h2 className="mt-4 text-lg font-bold group-hover:text-sky-700">{mod.title}</h2>
                <p className="mt-2 text-sm opacity-80">{mod.desc}</p>
              </div>
              <div className="mt-4 inline-flex items-center gap-1 text-sm font-bold text-sky-700">
                Open Module <ArrowRight className="h-4 w-4" />
              </div>
            </Link>
          );
        })}
      </section>
    </div>
  );
}
