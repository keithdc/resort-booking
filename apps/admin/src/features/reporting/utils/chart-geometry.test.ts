/**
 * @file apps/admin/src/features/reporting/utils/chart-geometry.test.ts
 * @feature reporting
 */

import { describe, expect, it } from 'vitest';
import {
  areaPath,
  BAR_MAX_WIDTH,
  barPath,
  linePath,
  niceCeiling,
  occupancyGeometry,
  plotBox,
  revenueGeometry,
  slotsFor,
} from './chart-geometry';
import type { ChartBucket } from './report-chart';

const AREA = { width: 400, height: 200, left: 50, right: 50, top: 10, bottom: 30 }; // plot 300 x 160

function bucket(key: string, revenueCents: number, occupancyPercent: number): ChartBucket {
  return { key, label: key, title: key, dates: [key], revenueCents, occupiedNights: 0, occupancyPercent };
}

describe('plotBox and slotsFor', () => {
  it('works out the plot from the margins', () => {
    expect(plotBox(AREA)).toEqual({ left: 50, right: 350, top: 10, bottom: 170, width: 300, height: 160 });
  });

  it('gives each bucket an equal, touching slot with its centre', () => {
    const slots = slotsFor(3, plotBox(AREA));

    expect(slots.map((slot) => slot.x)).toEqual([50, 150, 250]);
    expect(slots.map((slot) => slot.centerX)).toEqual([100, 200, 300]);
    expect(slotsFor(0, plotBox(AREA))).toEqual([]);
  });
});

describe('niceCeiling', () => {
  it('rounds up to a clean number whose half is clean too', () => {
    expect(niceCeiling(54940)).toBe(60000);
    expect(niceCeiling(100000)).toBe(100000);
    expect(niceCeiling(15000)).toBe(20000);
    expect(niceCeiling(7)).toBe(8);
    expect(niceCeiling(99999)).toBe(100000);
    expect(niceCeiling(1)).toBe(1);
  });

  it('never goes below the value, and zero stays zero', () => {
    for (const value of [1, 3, 37, 999, 12345, 54940, 250000]) {
      expect(niceCeiling(value)).toBeGreaterThanOrEqual(value);
    }
    expect(niceCeiling(0)).toBe(0);
    expect(niceCeiling(-5)).toBe(0);
  });
});

describe('revenueGeometry', () => {
  it('scales columns to the clean ceiling, so the tallest does not touch the top, and stands them on the baseline', () => {
    const geometry = revenueGeometry([bucket('a', 54940, 0), bucket('b', 27470, 0)], AREA);

    expect(geometry.ceilingCents).toBe(60000);
    expect(geometry.ticks).toEqual([0, 30000, 60000]);
    expect(geometry.bars[0]?.height).toBeCloseTo((54940 / 60000) * 160);
    expect(geometry.bars[1]?.height).toBeCloseTo((27470 / 60000) * 160);
    expect(geometry.bars[0] && geometry.bars[0].y + geometry.bars[0].height).toBeCloseTo(170);
  });

  it('keeps columns thin, however few there are, centred in their slot', () => {
    const geometry = revenueGeometry([bucket('a', 100, 0), bucket('b', 100, 0)], AREA);

    expect(geometry.bars.map((bar) => bar.width)).toEqual([BAR_MAX_WIDTH, BAR_MAX_WIDTH]);
    expect(geometry.bars[0]?.x).toBe(125 - BAR_MAX_WIDTH / 2);
    expect(geometry.bars[0] && geometry.bars[0].x + geometry.bars[0].width / 2).toBe(125);
  });

  it('leaves a gap between columns on a crowded chart', () => {
    const many = Array.from({ length: 30 }, (_unused, index) => bucket(String(index), 100, 0));
    const geometry = revenueGeometry(many, AREA);
    const [first, second] = geometry.bars;

    expect(first && second && second.x - (first.x + first.width)).toBeGreaterThan(2);
  });

  it('gives every bucket its own non-overlapping slot as the hit target', () => {
    const geometry = revenueGeometry([bucket('a', 1, 0), bucket('b', 1, 0), bucket('c', 1, 0)], AREA);

    expect(geometry.bars.map((bar) => bar.slotX)).toEqual([50, 150, 250]);
    expect(geometry.bars.map((bar) => bar.slotWidth)).toEqual([100, 100, 100]);
  });

  it('finds the best bucket, the first when tied, and none when there is no revenue', () => {
    expect(revenueGeometry([bucket('a', 5, 0), bucket('b', 9, 0), bucket('c', 9, 0)], AREA).peakIndex).toBe(1);
    expect(revenueGeometry([bucket('a', 0, 0)], AREA).peakIndex).toBeNull();
  });

  it('draws flat columns when there is no revenue, and nothing when there are no buckets', () => {
    expect(revenueGeometry([bucket('a', 0, 0)], AREA)).toMatchObject({ ceilingCents: 0, ticks: [0] });
    expect(revenueGeometry([bucket('a', 0, 0)], AREA).bars[0]?.height).toBe(0);
    expect(revenueGeometry([], AREA)).toMatchObject({ bars: [], ceilingCents: 0, peakIndex: null });
  });
});

describe('occupancyGeometry', () => {
  it('puts occupancy on a 0 to 100 line through the middle of each slot', () => {
    const geometry = occupancyGeometry([bucket('a', 0, 0), bucket('b', 0, 50), bucket('c', 0, 100)], AREA);

    expect(geometry.points.map((point) => point.y)).toEqual([170, 90, 10]);
    expect(geometry.points.map((point) => point.x)).toEqual([100, 200, 300]);
  });

  it('keeps wild percentages inside the plot', () => {
    const geometry = occupancyGeometry([bucket('a', 0, 140), bucket('b', 0, -5)], AREA);

    expect(geometry.points.map((point) => point.y)).toEqual([10, 170]);
  });

  it('finds the fullest bucket, and none when nothing was occupied', () => {
    expect(occupancyGeometry([bucket('a', 0, 20), bucket('b', 0, 75), bucket('c', 0, 40)], AREA).peakIndex).toBe(1);
    expect(occupancyGeometry([bucket('a', 0, 0), bucket('b', 0, 0)], AREA).peakIndex).toBeNull();
  });
});

describe('paths', () => {
  it('joins points into a line, rounded to one decimal', () => {
    expect(linePath([{ x: 1.234, y: 2 }, { x: 3, y: 4.56 }])).toBe('M1.2 2 L3 4.6');
    expect(linePath([])).toBe('');
  });

  it('closes the wash under the line down to the baseline, and draws none for a single point', () => {
    expect(areaPath([{ x: 10, y: 5 }, { x: 20, y: 8 }], 30)).toBe('M10 5 L20 8 L20 30 L10 30 Z');
    expect(areaPath([{ x: 10, y: 5 }], 30)).toBe('');
    expect(areaPath([], 30)).toBe('');
  });

  it('rounds the top of a column and keeps its foot square', () => {
    const path = barPath({ x: 10, y: 20, width: 12, height: 50 }, 4);

    expect(path).toBe('M10 70 L10 24 Q10 20 14 20 L18 20 Q22 20 22 24 L22 70 Z');
    expect(path.startsWith('M10 70')).toBe(true);
    expect(path).not.toContain('Q10 70');
  });

  it('never rounds more than the column allows, and draws nothing for no height', () => {
    expect(barPath({ x: 0, y: 8, width: 6, height: 2 }, 4)).toContain('Q0 8 2 8');
    expect(barPath({ x: 0, y: 8, width: 6, height: 0 })).toBe('');
  });
});
