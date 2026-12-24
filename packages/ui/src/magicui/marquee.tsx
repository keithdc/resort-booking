/**
 * @file packages/ui/src/magicui/marquee.tsx
 * @shared Magic UI Marquee — https://magicui.design/docs/components/marquee
 * @dependencies @mui/material
 */

'use client';

import { Box, Button, keyframes } from '@mui/material';
import { useState, type ReactNode } from 'react';

interface MarqueeProps {
  children: ReactNode;
  durationSeconds?: number;
}

const scroll = keyframes`
  from { transform: translateX(0); }
  to { transform: translateX(-50%); }
`;

/**
 * Infinite horizontal row. Duplicate the children so the loop is seamless.
 *
 * Moving content that lasts longer than 5 seconds needs a way to stop it (WCAG 2.2.2): a Pause button, plus it
 * pauses on hover and while a link inside has keyboard focus. With "reduce motion" on it does not move at all.
 * The duplicate copy is `inert` so its links are not a second set of Tab stops.
 */
export function Marquee({ children, durationSeconds = 28 }: MarqueeProps): React.JSX.Element {
  const [paused, setPaused] = useState(false);
  return (
    <Box sx={{ position: 'relative' }}>
      <Box sx={{ overflow: 'hidden', width: '100%' }}>
        <Box
          sx={{
            display: 'flex',
            width: 'max-content',
            animation: `${scroll} ${durationSeconds}s linear infinite`,
            animationPlayState: paused ? 'paused' : 'running',
            '&:hover, &:focus-within': { animationPlayState: 'paused' },
            '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
          }}
        >
          <Box sx={{ display: 'flex', gap: 2, pr: 2 }}>{children}</Box>
          <Box sx={{ display: 'flex', gap: 2, pr: 2 }} aria-hidden inert>
            {children}
          </Box>
        </Box>
      </Box>
      <Button
        size="small"
        variant="contained"
        color="inherit"
        onClick={(): void => setPaused((value) => !value)}
        aria-pressed={paused}
        sx={{
          position: 'absolute',
          top: 8,
          right: 8,
          minWidth: 0,
          bgcolor: 'background.paper',
          color: 'text.primary',
          '&:hover': { bgcolor: 'background.paper' },
          '@media (prefers-reduced-motion: reduce)': { display: 'none' },
        }}
      >
        {paused ? 'Play' : 'Pause'}
      </Button>
    </Box>
  );
}
