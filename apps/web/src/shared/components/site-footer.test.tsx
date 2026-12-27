// @vitest-environment jsdom
/**
 * @file apps/web/src/shared/components/site-footer.test.tsx
 * @shared Guest site footer
 */

import type { PropertySummary } from '@resort-booking/shared-types';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SiteFooter } from './site-footer';

const api = vi.hoisted(() => ({ fetchProperties: vi.fn<() => Promise<PropertySummary[]>>() }));

vi.mock('@/features/property/services/property-api', () => ({ fetchProperties: api.fetchProperties }));
vi.mock('./guest-anchor-link', () => ({
  GuestAnchorLink: ({ children }: { children: React.ReactNode }): React.JSX.Element => <a href="#search">{children}</a>,
}));

const PROPERTY = {
  id: 'p1',
  slug: 'alpine-lake',
  name: 'Alpine Lake',
  addressLine: '1 Lake Road',
  postalCode: '74000',
  city: 'Annecy',
  countryCode: 'FR',
  phone: '+33 4 50 00 00 00',
  email: 'hello@alpine.example',
} as PropertySummary;

describe('SiteFooter', () => {
  beforeEach(() => {
    api.fetchProperties.mockReset();
  });

  afterEach(cleanup);

  it('lists the properties and the contact details of the first one', async () => {
    api.fetchProperties.mockResolvedValue([PROPERTY]);

    render(await SiteFooter());

    expect(screen.getByRole('link', { name: 'Alpine Lake' }).getAttribute('href')).toBe('/properties/alpine-lake');
    expect(screen.getByRole('link', { name: '+33 4 50 00 00 00' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'hello@alpine.example' })).toBeTruthy();
  });

  it('still renders, with a plain message, when the API cannot be reached (the page must not crash)', async () => {
    api.fetchProperties.mockRejectedValue(new Error('fetch failed'));

    render(await SiteFooter());

    expect(screen.getByText('Humphreys')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Our properties' }).getAttribute('href')).toBe('/properties');
    expect(screen.getByText('Our properties could not be loaded just now. Please try again in a moment.')).toBeTruthy();
    expect(screen.getByText('Phone and email appear on each property.')).toBeTruthy();
  });

  it('stops waiting after 3 seconds when the API is slow to wake, and shows the footer without the list', async () => {
    vi.useFakeTimers();
    try {
      api.fetchProperties.mockReturnValue(new Promise<PropertySummary[]>(() => undefined));

      const footer = SiteFooter();
      await vi.advanceTimersByTimeAsync(2999);
      let done = false;
      void footer.then((): void => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      render(await footer);

      expect(screen.getByText('Our properties could not be loaded just now. Please try again in a moment.')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not wait at all when the API answers at once', async () => {
    api.fetchProperties.mockResolvedValue([PROPERTY]);

    render(await SiteFooter());

    expect(screen.getByRole('link', { name: 'Alpine Lake' })).toBeTruthy();
  });

  it('says listings are coming, not that something failed, when there are simply none', async () => {
    api.fetchProperties.mockResolvedValue([]);

    render(await SiteFooter());

    expect(screen.getByText('Listings go live when a property is published.')).toBeTruthy();
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
  });
});
