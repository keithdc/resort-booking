// @vitest-environment jsdom
/**
 * @file apps/web/src/test/a11y.test.tsx
 * @shared axe-core checks on the guest booking path (docs/21-accessibility.md)
 */

import type { GuestBooking, GuestBookingLookupRequest } from '@resort-booking/shared-types';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SiteHeader } from '@/shared/components/site-header';
import { StayPreviewCard } from '@/features/houses/components/stay-preview-card';
import { ManageBookingPage } from '@/features/bookings/components/manage-booking-page';
import { StaySearchBar } from '@/features/property/components/stay-search-bar';
import { a11yViolations } from './axe';

const api = vi.hoisted(() => ({
  lookupBooking: vi.fn<(request: GuestBookingLookupRequest) => Promise<GuestBooking>>(),
  cancelBooking: vi.fn(),
  fetchRebookAvailability: vi.fn(),
  quoteRebook: vi.fn(),
  rebookBooking: vi.fn(),
}));
vi.mock('@/features/bookings/services/bookings-api', () => api);
vi.mock('next/navigation', () => ({
  useRouter: (): { push: () => void } => ({ push: (): void => undefined }),
  usePathname: (): string => '/',
}));
vi.mock('@/shared/hooks/use-availability', () => ({
  usePropertyUnavailable: (): { unavailable: never[]; refresh: () => void } => ({ unavailable: [], refresh: (): void => undefined }),
}));

const BOOKING: GuestBooking = {
  reference: 'BK-ABC1234567',
  reservationId: 'r1',
  stayName: 'Lake Chalet',
  propertyName: 'Alpine Lake',
  checkIn: '2027-07-10',
  checkOut: '2027-07-12',
  guestCount: 2,
  bookerName: 'Ada',
  totalCents: 96000,
  currencyCode: 'EUR',
  status: 'confirmed',
  canCancel: true,
  cancelBlockedReason: null,
  refundQuote: { paidCents: 96000, refundPercent: 75, refundCents: 72000, currencyCode: 'EUR', daysBeforeCheckIn: 4 },
  refund: null,
  rebookable: false,
  canChangeDates: false,
  changeDatesBlockedReason: 'The dates of this booking cannot be changed.',
  replacedByReference: null,
  extras: [],
};

describe('accessibility (axe)', () => {
  afterEach(cleanup);

  it('the check itself catches broken markup (an image with no alt text)', async () => {
    // Deliberately broken markup (built without JSX, so the lint rule that forbids it is not bypassed): proves the check can fail.
    const { container } = render(createElement('img', { src: '/x.jpg' }));
    expect((await a11yViolations(container)).join(' ')).toContain('image-alt');
  });

  it('site header and menu', async () => {
    const { container } = render(<SiteHeader />);
    expect(await a11yViolations(container)).toEqual([]);
  });

  it('stay preview card, phone sheet and desktop popup', async () => {
    const stay = {
      houseId: 'h1',
      name: 'Lake Chalet',
      priceLabel: '€480',
      href: '/properties/alpine-lake/stays/lake-chalet',
      city: 'Annecy',
      capacity: 4,
      coverPhotoUrl: '/photo.jpg',
      nightsLabel: 'for 2 nights',
    };
    const popup = render(<StayPreviewCard variant="popup" stay={stay} onClose={(): void => undefined} onHover={undefined} />);
    expect(await a11yViolations(popup.container)).toEqual([]);
    popup.unmount();
    render(<StayPreviewCard variant="sheet" stay={stay} onClose={(): void => undefined} onHover={undefined} />);
    expect(await a11yViolations(document.body)).toEqual([]);
  });

  it('stay search bar', async () => {
    const { container } = render(
      <StaySearchBar initial={{ checkIn: '2099-07-10', checkOut: '2099-07-12', nights: '2', guestCount: '3', propertySlug: 'alpine-lake' }} />,
    );
    expect(await a11yViolations(container)).toEqual([]);
  });

  it('manage booking: lookup form, with and without an error', async () => {
    api.lookupBooking.mockRejectedValue(new Error('No booking matches those details.'));
    const { container } = render(<ManageBookingPage />);
    expect(await a11yViolations(container)).toEqual([]);

    fireEvent.change(screen.getByLabelText(/booking reference/i), { target: { value: 'BK-ABC1234567' } });
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'ada@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /find my booking/i }));
    await screen.findByRole('alert');
    expect(await a11yViolations(container)).toEqual([]);
  });

  it('manage booking: a found booking', async () => {
    api.lookupBooking.mockResolvedValue(BOOKING);
    const { container } = render(<ManageBookingPage />);
    fireEvent.change(screen.getByLabelText(/booking reference/i), { target: { value: 'BK-ABC1234567' } });
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'ada@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /find my booking/i }));
    await waitFor(() => expect(screen.getByText(/Lake Chalet/)).toBeTruthy());
    expect(await a11yViolations(container)).toEqual([]);
  });
});
