/**
 * @file apps/web/src/shared/components/back-button.tsx
 * @shared Guest "back" navigation
 * @dependencies next/link, @mui/material
 */

'use client';

import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { Box, Button } from '@mui/material';
import NextLink from 'next/link';
import type { MouseEvent } from 'react';

interface BackButtonProps {
  /** Where to go when there is no earlier page of ours to return to (opened from Google, a bookmark or a new tab). */
  fallbackHref: string;
  /** What the button says, for example "Back to properties". */
  label?: string;
  /** On a phone, float it over the photo below as a small icon button (the page puts the photo first). */
  floatingOnPhone?: boolean;
}

/**
 * True when "back" would stay on this site: there is an earlier history entry and the visitor did not arrive from
 * another site. A visitor who typed the address or came from a page of ours is sent back to where they were
 * (their search and dates are kept); anyone else goes to the page above this one.
 */
function canGoBackOnSite(): boolean {
  if (window.history.length <= 1) {
    return false;
  }
  if (document.referrer === '') {
    return true;
  }
  try {
    return new URL(document.referrer).origin === window.location.origin;
  } catch {
    return false;
  }
}

/**
 * A back button. It is a real link to `fallbackHref` (works without script and for search engines); with script it
 * returns to the previous page when that page is ours (the Next router follows the browser's history).
 */
export function BackButton({ fallbackHref, label = 'Back', floatingOnPhone = false }: BackButtonProps): React.JSX.Element {
  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    if (canGoBackOnSite()) {
      event.preventDefault();
      window.history.back();
    }
  };

  return (
    <Box
      sx={
        floatingOnPhone
          ? {
              mb: { xs: 0, md: 1 },
              position: { xs: 'absolute', md: 'static' },
              top: { xs: 'calc(12px + env(safe-area-inset-top))', md: 'auto' },
              left: { xs: 12, md: 'auto' },
              zIndex: 2,
            }
          : { mb: 1 }
      }
    >
      <Button
        component={NextLink}
        href={fallbackHref}
        onClick={onClick}
        startIcon={<ArrowBackIcon />}
        color="inherit"
        aria-label={label}
        sx={{
          minHeight: 44,
          ml: -1,
          color: 'text.secondary',
          ...(floatingOnPhone
            ? {
                ml: { xs: 0, md: -1 },
                minWidth: { xs: 44, md: 64 },
                px: { xs: 0, md: 1 },
                bgcolor: { xs: 'background.paper', md: 'transparent' },
                boxShadow: { xs: 2, md: 'none' },
                '&:hover': { bgcolor: { xs: 'background.paper', md: 'action.hover' } },
                '& .MuiButton-startIcon': { mr: { xs: 0, md: 1 }, ml: { xs: 0, md: -0.5 } },
              }
            : {}),
        }}
      >
        {floatingOnPhone ? <Box component="span" sx={{ display: { xs: 'none', md: 'inline' } }}>{label}</Box> : label}
      </Button>
    </Box>
  );
}
