import type { Metadata } from 'next';
import { Fraunces, Noto_Sans_Devanagari, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { AppShell } from '@/components/accessibility/AppShell';
import { SeniorModeProvider } from '@/hooks/useSeniorMode';

const fraunces = Fraunces({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

const notoSansDevanagari = Noto_Sans_Devanagari({
  subsets: ['devanagari', 'latin'],
  variable: '--font-devanagari',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Vastra-Bhoj-Guard — Festive Winter Travel & Food-Safety Companion',
  description:
    'Protect wedding leftovers from winter food spoilage, rent weather-matched winter wear with hotel pickup, and stay safe in dense highway fog.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${fraunces.variable} ${plusJakartaSans.variable} ${notoSansDevanagari.variable}`}
    >
      <body className="font-sans antialiased">
        <SeniorModeProvider>
          <AppShell>{children}</AppShell>
        </SeniorModeProvider>
      </body>
    </html>
  );
}
