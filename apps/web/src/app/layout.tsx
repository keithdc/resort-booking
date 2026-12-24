/**
 * @file apps/web/src/app/layout.tsx
 * @shared Guest root layout
 * @dependencies AppProviders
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
import { Box } from '@mui/material';
import { AppProviders } from '@/shared/components/app-providers';
import { CookieNotice } from '@/shared/components/cookie-notice';
import { SiteFooter } from '@/shared/components/site-footer';
import { SiteHeader } from '@/shared/components/site-header';
import { SkipLink } from '@/shared/components/skip-link';
import { SITE_NAME, siteUrl } from '@/shared/seo/site-url';

/**
 * Site-wide defaults: the page-title ending, the address every relative link in the metadata is built from, and
 * the default card. Each page sets its own title, description and canonical link.
 */
export function generateMetadata(): Metadata {
  const base = siteUrl();
  return {
    ...(base === null ? {} : { metadataBase: new URL(base) }),
    title: { default: `${SITE_NAME}: holiday stays, booked directly`, template: `%s | ${SITE_NAME}` },
    description: 'Book holiday stays directly with the owner. See which stays are free, pay securely and arrive.',
    applicationName: SITE_NAME,
    openGraph: { type: 'website', siteName: SITE_NAME, locale: 'en' },
  };
}

/**
 * Phones: render at device width and reach under the notch (`viewport-fit=cover`; sticky bars add the
 * safe-area insets). Pinch zoom stays on: it is never disabled.
 */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

interface RootLayoutProps {
  children: ReactNode;
}

/**
 * Guest HTML shell. Reading the request headers makes every page render per request, which the
 * Content-Security-Policy nonce (set in middleware.ts) needs: a pre-rendered page could not carry it.
 */
export default async function RootLayout({ children }: RootLayoutProps): Promise<React.JSX.Element> {
  await headers();
  return (
    <html lang="en">
      <body>
        <AppProviders>
          <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: ['100vh', '100dvh'] }}>
            <SkipLink />
            <SiteHeader />
            <Box component="main" id="main-content" tabIndex={-1} sx={{ flexGrow: 1, outline: 'none' }}>
              {children}
            </Box>
            <SiteFooter />
          </Box>
          <CookieNotice />
        </AppProviders>
      </body>
    </html>
  );
}
