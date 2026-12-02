/**
 * @file apps/web/src/shared/components/cookie-notice.tsx
 * @shared Guest cookie notice
 * @dependencies @mui/material
 */

'use client';

import CookieOutlinedIcon from '@mui/icons-material/CookieOutlined';
import { Button, Paper, Stack, Typography } from '@mui/material';
import { useEffect, useState } from 'react';

/**
 * Bump the number when the notice changes in a way people must see again (for example when a tracking or advertising tool
 * is added and this becomes a real consent choice).
 */
export const COOKIE_NOTICE_KEY = 'cookie-notice-v1';

function alreadySeen(): boolean {
  try {
    return window.localStorage.getItem(COOKIE_NOTICE_KEY) === 'seen';
  } catch {
    // Storage blocked (private window, strict settings): show the notice again next visit, never break the page.
    return false;
  }
}

function remember(): void {
  try {
    window.localStorage.setItem(COOKIE_NOTICE_KEY, 'seen');
  } catch {
    // Not saved: the notice is gone for this visit only.
  }
}

/**
 * The cookie notice shown on a first visit. The guest site uses only what it needs to work and sets no tracking or
 * advertising cookies, so this tells the visitor so and asks for nothing; it is not a consent choice. Remembering that it
 * was seen is itself the only thing it stores. It sits at the bottom, never covers the page with a wall, and is hidden
 * until the browser has read the saved answer (no flash for returning visitors).
 */
export function CookieNotice(): React.JSX.Element | null {
  const [visible, setVisible] = useState(false);

  useEffect((): void => {
    setVisible(!alreadySeen());
  }, []);

  if (!visible) {
    return null;
  }
  return (
    <Paper
      component="section"
      role="region"
      aria-label="Cookie notice"
      elevation={8}
      sx={{
        position: 'fixed',
        left: { xs: 8, sm: 16 },
        right: { xs: 8, sm: 16 },
        bottom: 'calc(8px + env(safe-area-inset-bottom))',
        mx: 'auto',
        maxWidth: 720,
        p: { xs: 1.5, sm: 2 },
        borderRadius: 3,
        border: 1,
        borderColor: 'divider',
        // Above the sticky booking bar and the header.
        zIndex: (theme): number => theme.zIndex.snackbar,
      }}
    >
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 1.5, sm: 2 }} alignItems={{ sm: 'center' }}>
        <CookieOutlinedIcon color="secondary" aria-hidden sx={{ display: { xs: 'none', sm: 'block' }, flexShrink: 0 }} />
        <Typography variant="body2" sx={{ flexGrow: 1 }}>
          <strong>Cookies.</strong> This site uses only the cookies and device storage it needs to work. It sets no tracking or
          advertising cookies.
        </Typography>
        <Button
          variant="contained"
          size="small"
          onClick={(): void => {
            remember();
            setVisible(false);
          }}
          sx={{ flexShrink: 0, minHeight: 44, px: 3 }}
        >
          OK, got it
        </Button>
      </Stack>
    </Paper>
  );
}
