/**
 * @file apps/web/src/features/houses/components/sticky-reserve-bar.tsx
 * @feature houses
 * @dependencies stay-quote-context, nightly-rate-label, money — shows the API's quote, no price math
 */

'use client';

import { Box, Button, Typography } from '@mui/material';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { formatShortDate } from '@/shared/utils/date-display';
import { formatCents } from '@/shared/utils/money';
import { scrollToElement } from '@/shared/utils/responsive';
import { checkoutHref } from '@/shared/utils/stay-query';
import { useStayQuote } from '../context/stay-quote-context';
import { nightlyRateParts } from '../utils/nightly-rate-label';

/** The id of the booking panel the bar scrolls to. */
export const BOOKING_PANEL_ID = 'book';

interface StickyReserveBarProps {
  propertySlug: string;
  houseSlug: string;
  /** A promo code from the link, carried on to the checkout page. */
  promoCode?: string;
  /** The stay's standard rate, shown until the guest's dates have a price. */
  standardRateCents: number;
  currencyCode: string;
}

/**
 * Phone-only bar pinned to the bottom of a stay page: the price (the quote for the chosen dates, or the
 * standard rate) and one button: Reserve goes to the checkout page, "Check dates" scrolls to the panel. It steps aside while that panel is
 * on screen, so there is never a second Reserve button next to the real one. It clears the home bar
 * via the safe-area inset. Hidden from `md`, where the panel sits beside the page text.
 */
export function StickyReserveBar({
  propertySlug,
  houseSlug,
  promoCode = '',
  standardRateCents,
  currencyCode,
}: StickyReserveBarProps): React.JSX.Element {
  const router = useRouter();
  const quote = useStayQuote();
  const [panelVisible, setPanelVisible] = useState(false);

  useEffect((): (() => void) => {
    const panel = document.getElementById(BOOKING_PANEL_ID);
    if (panel === null || typeof IntersectionObserver === 'undefined') {
      return (): void => undefined;
    }
    const observer = new IntersectionObserver((entries): void => {
      setPanelVisible(entries.some((entry): boolean => entry.isIntersecting));
    });
    observer.observe(panel);
    return (): void => observer.disconnect();
  }, []);

  const priced = quote !== null && quote.available;
  const rate = nightlyRateParts(quote, { nightlyRateCents: standardRateCents, currencyCode });
  const headline = priced
    ? formatCents(quote.totalCents, quote.currencyCode)
    : quote !== null
      ? 'Dates not available'
      : rate.rate;
  // "3 Dec – 4 Dec · 2 guests": the dates and party the price is for, so the bar says what Reserve will book.
  const detail = priced
    ? `${formatShortDate(quote.checkIn)} – ${formatShortDate(quote.checkOut)} · ${String(quote.guestCount)} guest${quote.guestCount === 1 ? '' : 's'}${quote.discounts.length > 0 ? ' · offer applied' : ''}`
    : quote !== null
      ? 'Pick other dates below'
      : 'Add dates to see the total';

  return (
    <>
      {/* Keeps the end of the page (footer links) from hiding behind the fixed bar. */}
      <Box aria-hidden sx={{ display: { xs: 'block', md: 'none' }, height: 'calc(72px + env(safe-area-inset-bottom))' }} />
      <Box
        component="aside"
        aria-label="Reserve this stay"
        data-hidden={panelVisible ? 'true' : 'false'}
        sx={{
          display: { xs: panelVisible ? 'none' : 'flex', md: 'none' },
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: (theme): number => theme.zIndex.appBar,
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 2,
          px: 2,
          pt: 1.25,
          pb: 'calc(10px + env(safe-area-inset-bottom))',
          pl: 'max(16px, env(safe-area-inset-left))',
          pr: 'max(16px, env(safe-area-inset-right))',
          bgcolor: 'background.paper',
          borderTop: 1,
          borderColor: 'divider',
          boxShadow: '0 -4px 16px rgba(0,0,0,0.08)',
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontWeight: 700, lineHeight: 1.2 }} noWrap>
            {headline}
            {priced ? (
              <Box component="span" sx={{ fontWeight: 400 }}>
                {` for ${String(quote.nights)} night${quote.nights === 1 ? '' : 's'}`}
              </Box>
            ) : null}
          </Typography>
          <Typography variant="body2" color="text.secondary" noWrap>
            {detail}
          </Typography>
        </Box>
        <Button
          variant="contained"
          size="large"
          sx={{ flexShrink: 0, minHeight: 48, px: 3 }}
          onClick={(): void => {
            // Dates with a price go straight to the checkout page; otherwise show the dates to pick.
            if (priced) {
              router.push(
                checkoutHref(
                  propertySlug,
                  houseSlug,
                  {
                    checkIn: quote.checkIn,
                    checkOut: quote.checkOut,
                    nights: String(quote.nights),
                    guestCount: String(quote.guestCount),
                    propertySlug,
                  },
                  promoCode,
                ),
              );
              return;
            }
            scrollToElement(document.getElementById(BOOKING_PANEL_ID));
          }}
        >
          {quote === null ? 'Check dates' : 'Reserve'}
        </Button>
      </Box>
    </>
  );
}
