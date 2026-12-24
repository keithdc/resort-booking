/**
 * @file apps/admin/src/app/layout.tsx
 * @shared Admin root layout
 * @dependencies AppProviders, StaffShell
 */

// The font is served from this site, not from Google: no visitor address is sent to a third party (docs/10 S-20).
// Latin and Latin Extended cover English, French, German, Polish and the other languages of the operators' guests.
import '@fontsource/source-sans-3/latin-400.css';
import '@fontsource/source-sans-3/latin-500.css';
import '@fontsource/source-sans-3/latin-600.css';
import '@fontsource/source-sans-3/latin-ext-400.css';
import '@fontsource/source-sans-3/latin-ext-500.css';
import '@fontsource/source-sans-3/latin-ext-600.css';
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { AppProviders } from '@/shared/components/app-providers';
import { StaffShell } from '@/shared/components/staff-shell';

export const metadata: Metadata = {
  // Each page sets its own title (WCAG 2.4.2); the template appends the app name.
  title: { default: 'Resort booking admin', template: '%s · Resort booking admin' },
};

// viewport-fit=cover lets the layout use env(safe-area-inset-*) on notched phones.
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

interface RootLayoutProps {
  children: ReactNode;
}

/**
 * Staff HTML shell with sidebar. Reading the request headers makes every page render per request, which the
 * Content-Security-Policy nonce (set in middleware.ts) needs.
 */
export default async function RootLayout({ children }: RootLayoutProps): Promise<React.JSX.Element> {
  await headers();
  return (
    <html lang="en">
      <body>
        <AppProviders>
          <StaffShell>{children}</StaffShell>
        </AppProviders>
      </body>
    </html>
  );
}
