import Image from 'next/image';

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-8">
        <div className="flex items-center gap-3">
          <Image src="/bhojguard-logo.svg" alt="" width={34} height={40} />
          <div>
            <div className="text-sm font-black uppercase tracking-[0.18em] text-black">BhojGuard</div>
            <div className="text-xs text-black/70">Stay safe. Stay warm. Share more.</div>
          </div>
        </div>
        <div className="text-center text-xs text-black/70 sm:text-right">
          <div>Made by Shourya</div>
          <a className="font-bold text-black underline underline-offset-2" href="mailto:SHOURYAMISHRA55@GMAIL.COM">
            SHOURYAMISHRA55@GMAIL.COM
          </a>
        </div>
      </div>
    </footer>
  );
}
