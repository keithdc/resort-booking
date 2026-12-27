/**
 * @file apps/web/src/shared/components/cancellation-policy.tsx
 * @shared Guest-facing cancellation and date-change terms, scannable
 * @dependencies cancellation-policy utils — words what the API returned
 */

'use client';

import type { CancellationPolicy } from '@resort-booking/shared-types';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { Accordion, AccordionDetails, AccordionSummary, Box, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import {
  buildRefundSegments,
  describeRebooking,
  describeRefundHeadline,
  termsParagraphs,
  type RefundSegment,
} from '../utils/cancellation-policy';

const ANCHOR = 'cancellation-policy';

interface CancellationPolicySectionProps {
  /** The API's policy, or null when it could not be loaded. */
  policy: CancellationPolicy | null;
  currencyCode: string;
  /** Check-in as YYYY-MM-DD when the guest has chosen dates; turns "7 days before" into a date. */
  checkIn?: string | undefined;
  /** Shown inside a sheet that already has its own title and no page anchor: drops the heading and the id. */
  embedded?: boolean;
}

/**
 * "Cancellation and changes": a one-line summary, the refund steps in order, and the full terms
 * folded below (how days are counted, changing dates and its fee, what happens if the property
 * cancels, and that the 14-day withdrawal right does not apply). Shown before the guest books so
 * there are no surprises. Legal wording needs a lawyer's sign-off.
 */
export function CancellationPolicySection({
  policy,
  currencyCode,
  checkIn,
  embedded = false,
}: CancellationPolicySectionProps): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);

  // The checkout tick-box links here. The withdrawal wording is in the fold, so open it.
  useEffect((): (() => void) => {
    if (embedded) {
      return (): void => undefined;
    }
    const openOnHash = (): void => {
      if (window.location.hash === `#${ANCHOR}`) {
        setExpanded(true);
      }
    };
    openOnHash();
    window.addEventListener('hashchange', openOnHash);
    return (): void => window.removeEventListener('hashchange', openOnHash);
  }, [embedded]);

  const anchorId = embedded ? undefined : ANCHOR;

  if (policy === null) {
    return (
      <Box component="section" id={anchorId} aria-label="Cancellation and changes" sx={{ mb: embedded ? 0 : 3, scrollMarginTop: 96 }}>
        {embedded ? null : (
          <Typography variant="h6" component="h2" gutterBottom>
            Cancellation and changes
          </Typography>
        )}
        <Typography color="text.secondary">
          The cancellation terms could not be loaded right now. Please contact the property before booking.
        </Typography>
      </Box>
    );
  }
  const headline = describeRefundHeadline(policy.tiers, checkIn);
  const segments = buildRefundSegments(policy.tiers, checkIn);
  const hasDates = segments.some((segment): boolean => segment.window !== null);
  const customTerms = termsParagraphs(policy.termsText);

  return (
    <Box component="section" id={anchorId} aria-label="Cancellation and changes" sx={{ mb: embedded ? 0 : 3, scrollMarginTop: 96 }}>
      {embedded ? null : (
        <Typography variant="h6" component="h2" gutterBottom>
          Cancellation and changes
        </Typography>
      )}
      {headline === null ? (
        <Typography color="text.secondary" sx={{ mb: 1 }}>
          The refund terms for this property have not been published yet. Please contact the property before booking.
        </Typography>
      ) : (
        <>
          <Typography sx={{ fontWeight: 600, mb: 1.5 }}>{headline}</Typography>
          <Box
            component="ol"
            aria-label="Refund by cancellation date"
            sx={{
              listStyle: 'none',
              m: 0,
              mb: 1,
              p: 0,
              display: 'grid',
              // Phone: one outlined list with thin dividers, like the folded terms below. From sm: separate cards.
              gap: { xs: 0, sm: 1.5 },
              gridTemplateColumns: { xs: '1fr', sm: `repeat(${Math.min(segments.length, 4)}, minmax(0, 1fr))` },
              border: { xs: 1, sm: 0 },
              borderColor: 'divider',
              borderRadius: 1,
              overflow: 'hidden',
            }}
          >
            {segments.map((segment): React.JSX.Element => (
              <SegmentItem key={segment.key} segment={segment} />
            ))}
          </Box>
          {hasDates ? (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              Deadlines are at 00:00, property local time.
            </Typography>
          ) : null}
        </>
      )}
      <Accordion
        disableGutters
        variant="outlined"
        expanded={expanded}
        onChange={(_event, next): void => setExpanded(next)}
        sx={{ mt: 1, borderRadius: 1, borderColor: 'text.disabled', '&::before': { display: 'none' } }}
      >
        <AccordionSummary
          expandIcon={<ExpandMoreIcon />}
          aria-controls="cancellation-terms-content"
          id="cancellation-terms-header"
        >
          <Typography sx={{ fontWeight: 600 }}>Full cancellation terms</Typography>
        </AccordionSummary>
        <AccordionDetails id="cancellation-terms-content" sx={{ pt: 0, pb: 2.5, px: { xs: 2, sm: 3 } }}>
          <Box sx={{ display: 'grid', gap: 2.5 }}>
            {customTerms.length === 0 ? (
              <>
                <TermRow label="Changing dates">{describeRebooking(policy, currencyCode)}</TermRow>
                <TermRow label="How days are counted">Days are counted before check-in at 00:00, property local time.</TermRow>
                <TermRow label="If the property cancels">If the property has to cancel, you get 100% of what you paid back.</TermRow>
                <TermRow label="Right of withdrawal" emphasis>
                  You have no 14-day right of withdrawal because this is a booking for specific dates.
                </TermRow>
              </>
            ) : (
              <>
                {/* Plain, like the owner's paragraphs: a label on this one row alone would look out of place. */}
                <Typography>{describeRebooking(policy, currencyCode)}</Typography>
                {/* The property's own wording, as plain text. Line breaks inside a paragraph are kept. */}
                {customTerms.map((paragraph, index): React.JSX.Element => (
                  <Typography key={`${String(index)}-${paragraph.slice(0, 20)}`} sx={{ whiteSpace: 'pre-line' }}>
                    {paragraph}
                  </Typography>
                ))}
              </>
            )}
          </Box>
        </AccordionDetails>
      </Accordion>
    </Box>
  );
}

interface TermRowProps {
  label: string;
  /** Tints the row so the one term guests must not miss stands out. */
  emphasis?: boolean;
  children: string;
}

/** One term: a short bold label over its sentence, with room around it. */
function TermRow({ label, emphasis = false, children }: TermRowProps): React.JSX.Element {
  return (
    <Box
      sx={{
        ...(emphasis
          ? { borderLeft: 4, borderLeftColor: 'info.main', bgcolor: 'action.hover', borderRadius: 1, px: 2, py: 1.5 }
          : {}),
      }}
    >
      <Typography variant="subtitle2" component="h4" sx={{ fontWeight: 700, mb: 0.5 }}>
        {label}
      </Typography>
      <Typography>{children}</Typography>
    </Box>
  );
}

interface SegmentItemProps {
  segment: RefundSegment;
}

function SegmentItem({ segment }: SegmentItemProps): React.JSX.Element {
  return (
    <Box
      component="li"
      data-tone={segment.tone}
      sx={{
        px: { xs: 1.5, sm: 2 },
        py: { xs: 1, sm: 1.25 },
        // Tall enough for the period, a date window and the refund; no taller (the cards used to be 148px with empty space).
        minHeight: { sm: 88 },
        display: 'flex',
        flexDirection: { xs: 'row', sm: 'column' },
        alignItems: { xs: 'center', sm: 'stretch' },
        justifyContent: { xs: 'space-between', sm: 'flex-start' },
        gap: { xs: 2, sm: 0.5 },
        borderRadius: { xs: 0, sm: 1 },
        border: { xs: 0, sm: 1 },
        borderColor: `${segment.tone}.main`,
        borderBottom: 1,
        borderBottomColor: { xs: 'divider', sm: `${segment.tone}.main` },
        '&:last-of-type': { borderBottom: { xs: 0, sm: 1 } },
        borderLeft: 4,
        borderLeftColor: `${segment.tone}.main`,
        bgcolor: 'background.paper',
      }}
    >
      <Box>
        <Typography variant="body2" color="text.secondary">
          {segment.period}
        </Typography>
        {segment.window !== null ? (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
            {segment.window}
          </Typography>
        ) : null}
      </Box>
      {/* The refund sits at the bottom of every card, so the four line up across the row. */}
      <Typography
        sx={{ fontWeight: 700, color: `${segment.tone}.dark`, mt: { xs: 0, sm: 'auto' }, pt: { xs: 0, sm: 0.5 }, textAlign: { xs: 'right', sm: 'left' }, flexShrink: 0 }}
      >
        {segment.refund}
      </Typography>
    </Box>
  );
}
