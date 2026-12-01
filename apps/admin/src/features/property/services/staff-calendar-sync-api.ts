/**
 * @file apps/admin/src/features/property/services/staff-calendar-sync-api.ts
 * @feature property
 * @dependencies api-client
 */

import type { AddCalendarLinkRequest, CalendarCheckResult, StayCalendarLink, StayCalendarSync } from '@resort-booking/shared-types';
import { getStaffApiOk, mutateStaffApiOk } from '@/shared/services/api-client';

/** A link and the answer of the read that was just made. */
export interface LinkWithCheck {
  link: StayCalendarLink;
  check: CalendarCheckResult;
}

/** The stay's calendar links with their health, and (for an admin) the private address of our own calendar. */
export function fetchCalendarSync(houseId: string): Promise<StayCalendarSync> {
  return getStaffApiOk<StayCalendarSync>(`/staff/houses/${encodeURIComponent(houseId)}/calendar-sync`);
}

/** Adds a link. The API reads the calendar first and refuses one that does not work, with a plain message. */
export function addCalendarLink(houseId: string, body: AddCalendarLinkRequest): Promise<LinkWithCheck> {
  return mutateStaffApiOk<LinkWithCheck>(`/staff/houses/${encodeURIComponent(houseId)}/calendar-links`, 'POST', body);
}

/** Reads one link now. */
export function checkCalendarLink(linkId: string): Promise<LinkWithCheck> {
  return mutateStaffApiOk<LinkWithCheck>(`/staff/calendar-links/${encodeURIComponent(linkId)}/check`, 'POST');
}

/** The answer to pausing or resuming: the link, and (only when it was resumed) the read that was made at once. */
export interface LinkWithOptionalCheck {
  link: StayCalendarLink;
  check: CalendarCheckResult | null;
}

/** Stops reading a link and frees its nights at once. The address is kept. */
export function pauseCalendarLink(linkId: string): Promise<LinkWithOptionalCheck> {
  return mutateStaffApiOk<LinkWithOptionalCheck>(`/staff/calendar-links/${encodeURIComponent(linkId)}/pause`, 'POST');
}

/** Reads a paused link again, right away. */
export function resumeCalendarLink(linkId: string): Promise<LinkWithOptionalCheck> {
  return mutateStaffApiOk<LinkWithOptionalCheck>(`/staff/calendar-links/${encodeURIComponent(linkId)}/resume`, 'POST');
}

/** Removes a link; its nights are free again. */
export function removeCalendarLink(linkId: string): Promise<null> {
  return mutateStaffApiOk<null>(`/staff/calendar-links/${encodeURIComponent(linkId)}`, 'DELETE');
}

/** Makes a new private address for our own calendar: the old one stops working at once. */
export function renewCalendarExport(houseId: string): Promise<{ url: string | null; path: string }> {
  return mutateStaffApiOk<{ url: string | null; path: string }>(`/staff/houses/${encodeURIComponent(houseId)}/calendar-export/renew`, 'POST');
}
