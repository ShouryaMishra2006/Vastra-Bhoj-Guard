import type { Metadata } from 'next';
import './globals.css';
import { AppShell } from '@/components/accessibility/AppShell';
import { SeniorModeProvider } from '@/hooks/useSeniorMode';

export const metadata: Metadata = {
  title: 'FogShield & Circular Winter Travel Concierge',
  description:
    'Vastra-Bhoj-Guard — Festive Winter Travel, Wedding Food-Safety Window, Circular Winter Gear & Fog Safety Companion',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SeniorModeProvider>
          <AppShell>{children}</AppShell>
        </SeniorModeProvider>
      </body>
    </html>
  );
}
