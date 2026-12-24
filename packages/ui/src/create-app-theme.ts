/**
 * @file packages/ui/src/create-app-theme.ts
 * @shared MUI theme tokens (8px radius, hospitality palette)
 * @dependencies @mui/material
 */

import { createTheme, type Theme, type ThemeOptions } from '@mui/material/styles';
import { adminThemeOptions } from './admin-theme-options';

export type AppSurface = 'guest' | 'admin';

/**
 * Builds the shared MUI theme. Guest uses a warmer paper. Admin layers its own, more confident tokens
 * (`admin-theme-options.ts`) on top; the guest theme is unchanged by them.
 */
export function createAppTheme(surface: AppSurface): Theme {
  const isGuest = surface === 'guest';

  const base: ThemeOptions = {
    shape: {
      borderRadius: 8,
    },
    palette: {
      mode: 'light',
      primary: {
        main: '#1b3a4b',
      },
      secondary: {
        // Darkened from #9a5b3c (4.4:1 on the tinted outlined chips): 5:1 or better on every guest surface (docs/21).
        main: '#8a4f33',
      },
      success: {
        main: '#2f6f4e',
      },
      info: {
        main: '#3d6b8a',
      },
      warning: {
        // Darkened from #b8862a (3.2:1): this one reads at 4.5:1 as text and behind white text (docs/21).
        main: '#8f6516',
      },
      background: {
        default: isGuest ? '#f7f3ee' : '#f4f4f2',
        paper: isGuest ? '#fffdf9' : '#ffffff',
      },
      text: {
        primary: '#1a1a1a',
        secondary: '#4a4a4a',
      },
    },
    typography: {
      fontFamily: '"Source Sans 3", "Helvetica Neue", Arial, sans-serif',
      h1: { fontWeight: 600, letterSpacing: '-0.03em' },
      h2: { fontWeight: 600, letterSpacing: '-0.02em' },
      h3: { fontWeight: 600, letterSpacing: '-0.02em' },
    },
    components: {
      // Keyboard focus ring for links, buttons and custom controls (WCAG 2.4.7, 1.4.11). Two tones, a white halo
      // inside a primary ring, so it shows on light and on dark surfaces. `:where` keeps it at the lowest
      // specificity, so a component's own focus style still wins. Text fields keep MUI's own 2px focus border.
      MuiCssBaseline: {
        styleOverrides: (theme) => ({
          ':where(a, button, summary, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [tabindex]):focus-visible': {
            outline: `2px solid ${theme.palette.primary.main}`,
            outlineOffset: 2,
            boxShadow: '0 0 0 2px #ffffff',
          },
        }),
      },
      // MUI buttons, icon buttons, tabs, menu items and clickable chips all draw on ButtonBase, which sets `outline: 0`
      // and relies on a faint ripple. That beats the global rule above, so the ring is repeated here for keyboard focus only.
      MuiButtonBase: {
        styleOverrides: {
          root: ({ theme }) => ({
            '&.Mui-focusVisible': {
              outline: `2px solid ${theme.palette.primary.main}`,
              outlineOffset: 2,
              boxShadow: '0 0 0 2px #ffffff',
            },
          }),
        },
      },
      MuiButton: {
        defaultProps: {
          disableElevation: true,
        },
        styleOverrides: {
          root: {
            borderRadius: 8,
            textTransform: 'none',
          },
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: 8,
          },
          // MUI's default border is about 1.7:1; form field edges need 3:1 (WCAG 1.4.11).
          notchedOutline: { borderColor: '#878787' },
          // Browsers paint saved logins blue and only behind the text, which cuts off at the eye button. Keep the field's own colours.
          input: ({ theme }) => ({
            '&:-webkit-autofill, &:-webkit-autofill:hover, &:-webkit-autofill:focus, &:-webkit-autofill:active, &:autofill': {
              WebkitBoxShadow: `0 0 0 100px ${theme.palette.background.paper} inset`,
              WebkitTextFillColor: theme.palette.text.primary,
              caretColor: theme.palette.text.primary,
              borderRadius: 'inherit',
              // Fallback for browsers that ignore the shadow: push their tint out of sight.
              transition: 'background-color 600000s 0s, color 600000s 0s',
            },
          }),
        },
      },
      MuiCard: {
        styleOverrides: {
          root: {
            borderRadius: 8,
            border: '1px solid',
            borderColor: 'divider',
            boxShadow: 'none',
          },
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: {
            borderRadius: 8,
          },
        },
      },
    },
  };

  return isGuest ? createTheme(base) : createTheme(base, adminThemeOptions());
}
