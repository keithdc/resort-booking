// @vitest-environment jsdom
/**
 * @file apps/admin/src/features/reservations/components/blocked-nights.test.tsx
 * @feature reservations
 * Nights another site holds (an imported calendar block): shown on the calendar as their own lane, never as a booking.
 */

import type { CalendarDayOccupancy } from '@resort-booking/shared-types';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { staffReservation } from '@/test/fixtures';
import { stayStatusStyle } from '@/shared/utils/status-style';
import { dayAriaLabel, dayHasActivity, dayLanes, dominantTone } from '../utils/calendar-cells';
import { CalendarDayCell } from './calendar-day-cell';
import { CalendarLegend } from './calendar-legend';
import { DayBookingCard } from './day-booking-card';

const BLOCKED_ONLY: CalendarDayOccupancy = { date: '2026-11-25', bookingCount: 0, rebookCount: 0, cancelledCount: 0, pendingCount: 0, blockedCount: 2 };
const BLOCK = staffReservation({ id: 'blk1', kind: 'block', status: 'active', bookerName: '', bookerEmail: '', reference: '', blockLabel: 'Airbnb', bookingSource: 'airbnb', totalCents: 0 });

describe('the calendar helpers', () => {
  it('counts a blocked day as busy, names the lane, and does not edge the day like a booking', () => {
    expect(dayHasActivity(BLOCKED_ONLY)).toBe(true);
    expect(dayLanes(BLOCKED_ONLY)).toEqual([{ tone: 'secondary', icon: 'blocked', count: 2, label: 'Blocked' }]);
    expect(dominantTone(BLOCKED_ONLY)).toBe('none');
    expect(dayAriaLabel('2026-11-25', BLOCKED_ONLY)).toBe('25 November 2026, 2 blocked by another site');
  });

  it('puts the blocked lane after the booking lanes', () => {
    const lanes = dayLanes({ ...BLOCKED_ONLY, bookingCount: 1, cancelledCount: 1 });
    expect(lanes.map((lane) => lane.icon)).toEqual(['booked', 'cancelled', 'blocked']);
  });

  it('styles a block as "Blocked", whatever its status', () => {
    expect(stayStatusStyle(BLOCK)).toEqual({ label: 'Blocked', tone: 'default', icon: 'blocked' });
  });
});

describe('the month grid and legend', () => {
  afterEach(cleanup);

  it('shows "2 Blocked" on a day and not "Open"', () => {
    render(<CalendarDayCell date="2026-11-25" day={BLOCKED_ONLY} selected={false} today={false} weekend={false} onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: /2 blocked by another site/ }).textContent).toContain('2 Blocked');
    expect(screen.queryByText('Open')).toBeNull();
  });

  it('explains the lane in the legend', () => {
    render(<CalendarLegend />);
    expect(within(screen.getByRole('list', { name: 'Legend' })).getByText('Blocked by another site')).toBeTruthy();
  });
});

describe('the day list row for blocked nights', () => {
  afterEach(cleanup);

  it('says which site holds the nights and how to free them, with no guest, price or reference, and nothing to open', () => {
    const open = vi.fn();
    render(<DayBookingCard stay={BLOCK} selected={false} onOpen={open} />);

    const row = screen.getByRole('group', { name: 'Nights blocked by Airbnb' });
    expect(within(row).getByText('Blocked by Airbnb')).toBeTruthy();
    expect(within(row).getByText('Blocked')).toBeTruthy();
    expect(row.textContent).toContain('Calendar sync');
    expect(screen.queryByRole('button')).toBeNull();
    expect(row.textContent).not.toMatch(/€|BK-|Open booking/);
  });

  it('falls back to "another site" when the link has no name', () => {
    render(<DayBookingCard stay={{ ...BLOCK, blockLabel: null }} selected={false} onOpen={vi.fn()} />);
    expect(screen.getByRole('group', { name: 'Nights blocked by another site' })).toBeTruthy();
  });

  it('still opens a real booking as before', () => {
    const open = vi.fn();
    render(<DayBookingCard stay={staffReservation({ id: 'real1' })} selected={false} onOpen={open} />);
    screen.getByRole('button').click();
    expect(open).toHaveBeenCalledWith('real1');
  });
});
