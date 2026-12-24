/**
 * @file skip-link.tsx
 * @feature shared
 * @dependencies MUI
 */

import { Link } from '@mui/material';

/**
 * First Tab stop on every page: invisible until focused, then jumps past the navigation to `#main-content`
 * (WCAG 2.4.1 Bypass Blocks).
 */
export function SkipLink(): React.JSX.Element {
  return (
    <Link
      href="#main-content"
      sx={{
        position: 'absolute',
        left: 8,
        top: -100,
        // Above MUI's tooltip layer (1500). A plain number, not a theme function: the web layout is a server component.
        zIndex: 2000,
        px: 2,
        py: 1,
        borderRadius: 1,
        bgcolor: 'background.paper',
        color: 'text.primary',
        fontWeight: 600,
        boxShadow: 3,
        '&:focus': { top: 8 },
      }}
    >
      Skip to main content
    </Link>
  );
}
