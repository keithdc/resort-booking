/**
 * @file apps/web/src/shared/components/expandable-text.tsx
 * @shared Long copy that shows a few lines on a phone, with "Show more"
 * @dependencies none
 */

'use client';

import { Box, Button, Typography } from '@mui/material';
import { useId, useState } from 'react';

/** Under this many characters the text is short enough to show whole, so there is nothing to expand. */
const SHORT_TEXT_LENGTH = 220;

interface ExpandableTextProps {
  text: string;
  /** Lines shown on a phone before "Show more". */
  lines?: number;
}

/**
 * A paragraph clamped to a few lines below `md` with a Show more / Show less button. From `md` the whole text
 * shows and the button is hidden. The clamp is CSS, so the server-rendered page never flashes the full text.
 */
export function ExpandableText({ text, lines = 4 }: ExpandableTextProps): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const textId = useId();
  const expandable = text.length > SHORT_TEXT_LENGTH;
  const clamped = expandable && !expanded;
  return (
    <Box sx={{ mb: 3 }}>
      <Typography
        id={textId}
        color="text.secondary"
        sx={{
          maxWidth: 720,
          whiteSpace: 'pre-line',
          ...(clamped
            ? {
                display: { xs: '-webkit-box', md: 'block' },
                WebkitBoxOrient: 'vertical',
                WebkitLineClamp: { xs: lines, md: 'unset' },
                overflow: { xs: 'hidden', md: 'visible' },
              }
            : {}),
        }}
      >
        {text}
      </Typography>
      {expandable ? (
        <Button
          size="small"
          aria-expanded={expanded}
          aria-controls={textId}
          onClick={(): void => setExpanded((current): boolean => !current)}
          sx={{ display: { xs: 'inline-flex', md: 'none' }, minHeight: 44, px: 0, fontWeight: 700, textDecoration: 'underline' }}
        >
          {expanded ? 'Show less' : 'Show more'}
        </Button>
      ) : null}
    </Box>
  );
}
