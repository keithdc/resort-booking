/**
 * @file apps/web/src/features/houses/components/checkout-page.tsx
 * @feature houses
 * @dependencies property-api, checkout-form — the page a phone guest reaches from "Reserve"
 */

import { Box, Container, Link as MuiLink, Paper, Stack, Typography } from '@mui/material';
import NextLink from 'next/link';
import {
  fetchCancellationPolicyOrNull,
  fetchExtras,
  fetchHouse,
  fetchProperty,
  fetchRequestOptions,
} from '@/features/property/services/property-api';
import { fetchPropertyOffersOrEmpty } from '@/features/property/services/offers-api';
import { stayPath } from '@/shared/seo/site-url';
import { orNotFound } from '@/shared/services/or-not-found';
import { BackButton } from '@/shared/components/back-button';
import { CancellationPolicySection } from '@/shared/components/cancellation-policy';
import { summarizeStaySearch } from '@/shared/utils/date-display';
import { offersForHouse } from '@/shared/utils/offers';
import { houseHref, type StayQuery } from '@/shared/utils/stay-query';
import { StayQuoteProvider } from '../context/stay-quote-context';
import { CheckoutForm } from './checkout-form';

interface CheckoutPageProps {
  propertySlug: string;
  houseSlug: string;
  stay: StayQuery;
  /** A promo code from the link, put in the promo field (the guest still presses Apply). */
  promoCode?: string;
}

/**
 * "Confirm and pay": the stay and dates at the top with a link back to change them, then name, email, phone,
 * extras, payment and the cancellation terms. The dates are fixed by the link; changing them goes back to the stay page.
 */
export async function CheckoutPage({
  propertySlug,
  houseSlug,
  stay,
  promoCode = '',
}: CheckoutPageProps): Promise<React.JSX.Element> {
  const [house, requestOptions, extras, property, policy, propertyOffers] = await Promise.all([
    orNotFound(fetchHouse(propertySlug, houseSlug)),
    fetchRequestOptions(propertySlug),
    fetchExtras(propertySlug),
    orNotFound(fetchProperty(propertySlug)),
    fetchCancellationPolicyOrNull(propertySlug),
    fetchPropertyOffersOrEmpty(propertySlug),
  ]);
  const offers = offersForHouse(propertyOffers, house.id);
  const changeHref = houseHref(house.propertySlug, house.slug, stay);

  return (
    <StayQuoteProvider>
      <Container sx={{ py: { xs: 2, md: 6 } }} maxWidth="sm">
        <BackButton fallbackHref={stayPath(house.propertySlug, house.slug)} label={`Back to ${house.name}`} />
        <Typography variant="h4" component="h1" sx={{ mt: 1, mb: 2 }}>
          Confirm and pay
        </Typography>
        <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
          <Stack direction="row" spacing={2} alignItems="flex-start" justifyContent="space-between">
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 700 }}>{house.name}</Typography>
              <Typography variant="body2" color="text.secondary">
                {house.propertyName}, {house.propertyCity}
              </Typography>
              <Typography variant="body2" sx={{ mt: 0.5 }}>
                {summarizeStaySearch(stay.checkIn, stay.checkOut, stay.guestCount)}
              </Typography>
            </Box>
            <MuiLink
              component={NextLink}
              href={changeHref}
              sx={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontWeight: 600, flexShrink: 0 }}
            >
              Change
            </MuiLink>
          </Stack>
        </Paper>
        <CheckoutForm
          mode="details"
          house={house}
          initialStay={stay}
          requestOptions={requestOptions}
          extras={extras}
          customRequestsEnabled={property.customRequestsEnabled}
          offers={offers}
          initialPromoCode={promoCode}
        />
        <Box sx={{ mt: 3 }}>
          <CancellationPolicySection policy={policy} currencyCode={house.currencyCode} checkIn={stay.checkIn} />
        </Box>
      </Container>
    </StayQuoteProvider>
  );
}
