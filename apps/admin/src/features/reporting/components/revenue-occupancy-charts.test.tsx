// @vitest-environment jsdom
/**
 * @file apps/admin/src/features/reporting/components/revenue-occupancy-charts.test.tsx
 * @feature reporting
 */

import type { ReportSeriesPoint } from '@resort-booking/shared-types';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildChartSeries, type ChartBucket } from '../utils/report-chart';
import { RevenueOccupancyCharts } from './revenue-occupancy-charts';

function day(date: string, revenueCents: number, occupiedNights: number): ReportSeriesPoint {
  return { date, revenueCents, occupiedNights, stayCount: occupiedNights, pendingCount: 0, cancelledCount: 0 };
}

// Three days at two stays: 480 € at 50%, 480 € at 50%, 240 € at 50% (as in the shared report fixture), but with a quiet day first.
const DAILY = [day('2027-07-09', 0, 0), day('2027-07-10', 48000, 1), day('2027-07-11', 24000, 2)];

function renderCharts(daily: ReportSeriesPoint[] = DAILY, onSelect: (bucket: ChartBucket) => void = vi.fn()): void {
  render(<RevenueOccupancyCharts buckets={buildChartSeries(daily, 2)} currencyCode="EUR" onSelect={onSelect} />);
}

const plain = (text: string | null): string => (text ?? '').replace(/\s/g, ' ');
const revenueGroup = (): HTMLElement => screen.getByRole('group', { name: /^Revenue for each/ });
const occupancyGroup = (): HTMLElement => screen.getByRole('group', { name: /^Occupancy for each/ });

describe('RevenueOccupancyCharts', () => {
  afterEach(cleanup);

  it('draws two charts, each with its own title and its own scale, not one chart with two', () => {
    renderCharts();

    expect(screen.getByRole('heading', { name: 'Revenue' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Occupancy' })).toBeTruthy();
    // Revenue's axis is money only, occupancy's is percent only: nothing is read against a second scale.
    expect(plain(revenueGroup().textContent)).not.toContain('%');
    expect(plain(occupancyGroup().textContent)).not.toContain('€');
    expect(plain(occupancyGroup().textContent)).toContain('0%');
    expect(plain(occupancyGroup().textContent)).toContain('50%');
    expect(plain(occupancyGroup().textContent)).toContain('100%');
  });

  it('puts clean round numbers on the money axis, not the biggest bucket', () => {
    renderCharts();

    const axis = plain(revenueGroup().textContent);
    expect(axis).toContain('0 €');
    expect(axis).toContain('300 €');
    expect(axis).toContain('600 €');
    expect(axis).not.toContain('274');
  });

  it('names only the best and the fullest day, in words beside the title', () => {
    renderCharts();

    expect(screen.getByText('Best day: 10 Jul 2027 · 480 €'.replace(/ /g, ' '), { normalizer: (text) => plain(text) })).toBeTruthy();
    expect(screen.getByText('Fullest day: 11 Jul 2027 · 100%')).toBeTruthy();
  });

  it('says nothing about a best day when there is no revenue, or nothing occupied', () => {
    renderCharts([day('2027-07-09', 0, 0), day('2027-07-10', 0, 0)]);

    expect(screen.queryByText(/^Best day/)).toBeNull();
    expect(screen.queryByText(/^Fullest day/)).toBeNull();
  });

  it('speaks of months, not days, for a long period', () => {
    const long = Array.from({ length: 60 }, (_unused, index): ReportSeriesPoint => {
      const date = new Date(Date.UTC(2027, 5, 1 + index)).toISOString().slice(0, 10);
      return day(date, index < 30 ? 1000 : 3000, 1);
    });
    renderCharts(long);

    expect(screen.getByText(/^Best month: /)).toBeTruthy();
    expect(screen.getByRole('group', { name: /^Revenue for each month/ })).toBeTruthy();
  });

  it('shows the day in a tooltip, value first, on hover, and hides it again when the pointer leaves', async () => {
    renderCharts();
    expect(screen.queryByRole('tooltip')).toBeNull();

    const column = screen.getAllByRole('button', { name: /10 Jul 2027: revenue/ })[0] as HTMLElement;
    await userEvent.hover(column);

    const tooltip = screen.getByRole('tooltip');
    expect(plain(tooltip.textContent)).toBe('10 Jul 2027480 €revenue50%full');
    // The value comes before the name of what it is.
    expect(plain(tooltip.textContent).indexOf('480 €')).toBeLessThan(plain(tooltip.textContent).indexOf('revenue'));

    await userEvent.unhover(column);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('shows the same tooltip to a keyboard user who focuses a day', () => {
    renderCharts();
    const column = screen.getAllByRole('button', { name: /11 Jul 2027: revenue/ })[0] as HTMLElement;

    fireEvent.focus(column);

    expect(plain(screen.getByRole('tooltip').textContent)).toBe('11 Jul 2027240 €revenue100%full');
    fireEvent.blur(column);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('opens the bookings of a day on a click or Enter or Space, once per press', () => {
    const onSelect = vi.fn();
    renderCharts(DAILY, onSelect);
    const column = screen.getAllByRole('button', { name: /10 Jul 2027: revenue/ })[0] as HTMLElement;

    fireEvent.click(column);
    fireEvent.keyDown(column, { key: 'Enter' });
    fireEvent.keyDown(column, { key: ' ' });
    fireEvent.keyDown(column, { key: 'a' });

    expect(onSelect).toHaveBeenCalledTimes(3);
    expect(onSelect.mock.calls[0]?.[0]).toMatchObject({ title: '10 Jul 2027' });
  });

  it('has one keyboard stop per day: the occupancy chart adds none', () => {
    renderCharts();

    expect(within(revenueGroup()).getAllByRole('button')).toHaveLength(3);
    expect(within(occupancyGroup()).queryAllByRole('button')).toHaveLength(0);
  });

  it('repeats every number in a table for screen readers', () => {
    renderCharts();

    const table = screen.getByRole('table', { name: /Revenue and occupancy for each day/ });
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    expect(plain(within(table).getByRole('row', { name: /10 Jul 2027/ }).textContent)).toContain('480,00 €');
  });
});
