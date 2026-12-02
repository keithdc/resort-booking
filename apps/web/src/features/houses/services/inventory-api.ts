/**
 * @file apps/web/src/features/houses/services/inventory-api.ts
 * @feature houses
 * @dependencies api-client
 */

import type { CreateHoldRequest, Hold, HouseSearchResult, Quote } from '@resort-booking/shared-types';
import { getApiOk } from '@/shared/services/api-client';

/**
 * Asks the API for nights, total, and availability.
 */
export function fetchQuote(
  houseId: string,
  checkIn: string,
  checkOut: string,
  guestCount: number,
  promoCode = '',
): Promise<Quote> {
  const params = new URLSearchParams({
    houseId,
    checkIn,
    checkOut,
    guestCount: String(guestCount),
  });
  if (promoCode.trim() !== '') {
    params.set('promoCode', promoCode.trim());
  }
  return getApiOk<Quote>(`/quotes?${params.toString()}`);
}

/**
 * Stay search. Nest filters availability and capacity.
 */
export function fetchStaySearch(
  checkIn: string,
  checkOut: string,
  guestCount: number,
  propertySlug: string,
): Promise<HouseSearchResult[]> {
  const params = new URLSearchParams({
    checkIn,
    checkOut,
    guestCount: String(guestCount),
  });
  if (propertySlug !== '') {
    params.set('propertySlug', propertySlug);
  }
  return getApiOk<HouseSearchResult[]>(`/search?${params.toString()}`);
}

/**
 * Starts a house hold. TTL is decided by the API.
 */
export function createHold(body: CreateHoldRequest): Promise<Hold> {
  return getApiOk<Hold>('/holds', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/**
 * Reloads a hold (including expired) so the form can stay filled.
 */
export function fetchHold(holdId: string): Promise<Hold> {
  return getApiOk<Hold>(`/holds/${encodeURIComponent(holdId)}`);
}

/**
 * Pressing Apply on a promo code: asks whether this email may use it. The API answers 409 PROMO_ALREADY_USED when a
 * once-per-guest code was already used with the address, so the guest hears it at once and not after pressing Pay.
 */
export function checkPromoForGuest(body: {
  houseId: string;
  checkIn: string;
  checkOut: string;
  guestCount: number;
  promoCode: string;
  bookerEmail: string;
}): Promise<null> {
  return getApiOk<null>('/quotes/promo-check', { method: 'POST', body: JSON.stringify(body) });
}
