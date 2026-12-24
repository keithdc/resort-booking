// @vitest-environment jsdom
/**
 * @file apps/admin/src/features/reporting/components/combined-chart.test.tsx
 * @feature reporting
 * @dependencies combined-chart
 */

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CombinedChart } from './combined-chart';
import type { ChartBucket } from '../utils/report-chart';

const BUCKET = {
  key: '2026-07-01',
  label: '1 Jul',
  title: 'Wednesday 1 July',
  revenueCents: 120000,
  occupancyPercent: 50,
  dates: ['2026-07-01'],
} as unknown as ChartBucket;

describe('CombinedChart accessibility', () => {
  it('keeps the columns reachable as buttons (the chart is a group, not an image) and repeats the numbers in a table', async () => {
    const onSelect = vi.fn();
    render(<CombinedChart buckets={[BUCKET]} currencyCode="EUR" onSelect={onSelect} />);
    expect(screen.getByRole('group', { name: /Revenue as bars and occupancy as a line/ })).toBeTruthy();
    expect(screen.getByRole('table', { name: /Revenue and occupancy/ })).toBeTruthy();
    const column = screen.getByRole('button', { name: /Wednesday 1 July: revenue/ });
    column.focus();
    await userEvent.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith(BUCKET);
  });
});
