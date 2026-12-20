import type { Metadata } from 'next';
import {
  Fraunces,
  JetBrains_Mono,
  Noto_Sans_Devanagari,
  Plus_Jakarta_Sans,
  Space_Grotesk,
} from 'next/font/google';
import './globals.css';
import { AppShell } from '@/components/accessibility/AppShell';
import { Snowfall } from '@/components/ambient/Snowfall';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { SeniorModeProvider } from '@/hooks/useSeniorMode';

const fraunces = Fraunces({
  subsets: ['latin'],
  style: ['normal', 'italic'],
  variable: '--font-display',
  display: 'swap',
});

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-grotesk',
  display: 'swap',
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

const notoSansDevanagari = Noto_Sans_Devanagari({
  subsets: ['devanagari', 'latin'],
  variable: '--font-devanagari',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Vastra-Bhoj-Guard — Winter Food Safety, Circular Wear & Fog Companion',
  description:
    'Protect leftover wedding and travel food from spoilage, rent or pass on winter wear with hotel pickup, and travel safely through dense highway fog.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${fraunces.variable} ${spaceGrotesk.variable} ${plusJakartaSans.variable} ${jetbrainsMono.variable} ${notoSansDevanagari.variable}`}
    >
      <body className="font-sans antialiased">
        <Snowfall />
        <SeniorModeProvider>
          <AppShell>{children}</AppShell>
          <SiteFooter />
        </SeniorModeProvider>
      </body>
    </html>
  );
}
