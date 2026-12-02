/**
 * @file apps/web/src/features/houses/components/stay-booking-panel.tsx
 * @feature houses
 * @dependencies checkout-form, use-compact-screen
 */

'use client';

import { useBelowDesktop } from '@/shared/hooks/use-compact-screen';
import { CheckoutForm, type CheckoutFormProps } from './checkout-form';

/**
 * The booking panel on a stay page. From `md` it is the whole checkout beside the page text. On a phone it is only the
 * dates, the price and a Reserve button that opens the checkout page (the long form would bury the page). The server
 * renders the desktop panel; a phone switches after hydration, well below the first screen.
 */
export function StayBookingPanel(props: Omit<CheckoutFormProps, 'mode'>): React.JSX.Element {
  const belowDesktop = useBelowDesktop();
  return <CheckoutForm {...props} mode={belowDesktop ? 'select' : 'full'} />;
}
