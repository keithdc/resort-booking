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
export function BackButton({ fallbackHref, label = 'Back' }: BackButtonProps): React.JSX.Element {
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
    <Box sx={{ mb: 1 }}>
      <Button
        component={NextLink}
        href={fallbackHref}
        onClick={onClick}
        startIcon={<ArrowBackIcon />}
        color="inherit"
        sx={{ minHeight: 44, ml: -1, color: 'text.secondary' }}
      >
        {label}
      </Button>
    </Box>
  );
}
