/**
 * @file apps/admin/src/shared/components/app-providers.tsx
 * @shared Admin MUI theme
 * @dependencies @mui/material, @resort-booking/ui
 */

'use client';

import { CssBaseline, GlobalStyles, ThemeProvider } from '@mui/material';
import { createTheme } from '@mui/material/styles';
import { AppRouterCacheProvider } from '@mui/material-nextjs/v15-appRouter';
import { createAppTheme } from '@resort-booking/ui';
import type { ReactNode } from 'react';
import { mobileThemeOptions } from '@/shared/utils/mobile-theme';

const theme = createTheme(createAppTheme('admin'), mobileThemeOptions());

interface AppProvidersProps {
  children: ReactNode;
}

/**
 * Admin theme + CssBaseline.
 */
export function AppProviders({ children }: AppProvidersProps): React.JSX.Element {
  return (
    <AppRouterCacheProvider>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        {/* WCAG 2.3.3: no sliding or fading for people who asked the OS for less motion. */}
        <GlobalStyles
          styles={{
            '@media (prefers-reduced-motion: reduce)': {
              '*, *::before, *::after': { animationDuration: '0.01ms !important', animationIterationCount: '1 !important', transitionDuration: '0.01ms !important' },
            },
          }}
        />
        {children}
      </ThemeProvider>
    </AppRouterCacheProvider>
  );
}
