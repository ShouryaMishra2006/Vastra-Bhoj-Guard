import Image from 'next/image';
import Link from 'next/link';

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-6 px-4 py-10">
        <Link href="/" className="flex items-center gap-3 group">
          <Image
            src="/bhojguard-logo.svg"
            alt="Vastra-Bhoj-Guard"
            width={34}
            height={40}
            className="transition-transform duration-200 group-hover:scale-105"
          />
          <div>
            <div className="text-sm font-extrabold uppercase tracking-[0.16em] text-neutral-950">
              Vastra-Bhoj-Guard
            </div>
            <div className="text-xs text-neutral-600">
              Safe winter food, circular warm wear, and fog-aware travel across North India.
            </div>
          </div>
        </Link>

        <div className="flex flex-wrap items-center gap-6 text-xs text-neutral-600">
          <Link href="/" className="hover:text-black transition-colors">
            Food Safety
          </Link>
          <Link href="/circular" className="hover:text-black transition-colors">
            Wear &amp; Pass On
          </Link>
          <Link href="/fog-mode" className="hover:text-black transition-colors">
            Fog Care
          </Link>
          <Link href="/concierge" className="hover:text-black transition-colors">
            Packing Guide
          </Link>
        </div>

        <div className="text-xs text-neutral-600 sm:text-right">
          <div>Made by Shourya</div>
          <a
            className="font-semibold text-neutral-950 underline underline-offset-4 hover:opacity-70 transition-opacity"
            href="mailto:SHOURYAMISHRA55@GMAIL.COM"
          >
            SHOURYAMISHRA55@GMAIL.COM
          </a>
        </div>
      </div>
    </footer>
  );
}
