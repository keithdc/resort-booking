/**
 * @file apps/admin/src/features/reporting/utils/chart-geometry.ts
 * @feature reporting
 * @dependencies report-chart
 *
 * Where everything goes in the two report charts (revenue columns, occupancy line). Pure arithmetic so it can be tested
 * without a browser. Both charts use the same left and right edges, so one day sits at the same x in both.
 */

import type { ChartBucket } from './report-chart';

export interface ChartArea {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface PlotBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

/** One day's (or month's) share of the width: the click and hover target, and the centre the marks sit on. */
export interface Slot {
  x: number;
  width: number;
  centerX: number;
}

export interface BarShape {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
  slotX: number;
  slotWidth: number;
  centerX: number;
}

export interface LinePoint {
  x: number;
  y: number;
}

export interface RevenueGeometry {
  bars: BarShape[];
  /** The top of the axis: a clean number at or above the biggest bucket. 0 when there is no revenue. */
  ceilingCents: number;
  /** The values the grid lines stand for: 0, half, and the ceiling. */
  ticks: number[];
  box: PlotBox;
  /** The biggest bucket (the first one when tied); null when there is no revenue. */
  peakIndex: number | null;
}

export interface OccupancyGeometry {
  points: LinePoint[];
  box: PlotBox;
  /** The fullest bucket (the first one when tied); null when nothing was occupied. */
  peakIndex: number | null;
}

/** A column is never thicker than this, however few there are: thin marks, plenty of air. */
export const BAR_MAX_WIDTH = 20;
const BAR_MIN_WIDTH = 3;
/** Of its slot, a column takes this share on a crowded chart; the rest is the gap between columns. */
const BAR_FILL = 0.6;
/** Steps whose half is also a clean number, so the middle grid line never reads "137,50 €". */
const CEILING_STEPS = [1, 2, 4, 6, 8, 10];

export function plotBox(area: ChartArea): PlotBox {
  const left = area.left;
  const right = area.width - area.right;
  const top = area.top;
  const bottom = area.height - area.bottom;
  return { left, right, top, bottom, width: right - left, height: bottom - top };
}

export function slotsFor(count: number, box: PlotBox): Slot[] {
  if (count === 0) {
    return [];
  }
  const width = box.width / count;
  return Array.from({ length: count }, (_unused, index: number): Slot => {
    const x = box.left + index * width;
    return { x, width, centerX: x + width / 2 };
  });
}

/**
 * The next clean number at or above `value` (1, 2, 4, 6, 8 times a power of ten): 54 940 becomes 60 000, so the axis
 * reads 0 / 300 / 600 and not 0 / 274,70 / 549,40. Zero stays zero.
 */
export function niceCeiling(value: number): number {
  if (!(value > 0)) {
    return 0;
  }
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const base = value / magnitude;
  const step = CEILING_STEPS.find((candidate: number): boolean => candidate >= base - 1e-9) ?? 10;
  return step * magnitude;
}

function firstIndexOfMax(values: readonly number[]): number | null {
  const max = Math.max(0, ...values);
  return max > 0 ? values.indexOf(max) : null;
}

/**
 * Thin columns for revenue, scaled to a clean ceiling and standing on one baseline.
 */
export function revenueGeometry(buckets: readonly ChartBucket[], area: ChartArea): RevenueGeometry {
  const box = plotBox(area);
  const slots = slotsFor(buckets.length, box);
  const values = buckets.map((bucket: ChartBucket): number => bucket.revenueCents);
  const ceilingCents = niceCeiling(Math.max(0, ...values));
  const bars = buckets.map((bucket: ChartBucket, index: number): BarShape => {
    const slot = slots[index] as Slot;
    const height = ceilingCents === 0 ? 0 : (bucket.revenueCents / ceilingCents) * box.height;
    const width = Math.max(BAR_MIN_WIDTH, Math.min(BAR_MAX_WIDTH, slot.width * BAR_FILL));
    return {
      key: bucket.key,
      x: slot.centerX - width / 2,
      y: box.bottom - height,
      width,
      height,
      slotX: slot.x,
      slotWidth: slot.width,
      centerX: slot.centerX,
    };
  });
  return {
    bars,
    ceilingCents,
    ticks: ceilingCents === 0 ? [0] : [0, ceilingCents / 2, ceilingCents],
    box,
    peakIndex: firstIndexOfMax(values),
  };
}

/**
 * The occupancy line: 0 to 100 percent, through the middle of each slot.
 */
export function occupancyGeometry(buckets: readonly ChartBucket[], area: ChartArea): OccupancyGeometry {
  const box = plotBox(area);
  const slots = slotsFor(buckets.length, box);
  const points = buckets.map((bucket: ChartBucket, index: number): LinePoint => ({
    x: (slots[index] as Slot).centerX,
    y: box.bottom - (Math.min(100, Math.max(0, bucket.occupancyPercent)) / 100) * box.height,
  }));
  return { points, box, peakIndex: firstIndexOfMax(buckets.map((bucket: ChartBucket): number => bucket.occupancyPercent)) };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * "M x y L x y" for an SVG path, rounded to one decimal. Empty for no points.
 */
export function linePath(points: readonly LinePoint[]): string {
  return points.map((point: LinePoint, index: number): string => `${index === 0 ? 'M' : 'L'}${round(point.x)} ${round(point.y)}`).join(' ');
}

/**
 * The soft wash under the line: the line, then down to the baseline and back. Empty below two points (nothing to fill).
 */
export function areaPath(points: readonly LinePoint[], baselineY: number): string {
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined || points.length < 2) {
    return '';
  }
  return `${linePath(points)} L${round(last.x)} ${round(baselineY)} L${round(first.x)} ${round(baselineY)} Z`;
}

/**
 * A column with a rounded top and a square foot, so it stands on the baseline like a column and not a pill. Empty when
 * the column has no height.
 */
export function barPath(bar: Pick<BarShape, 'x' | 'y' | 'width' | 'height'>, radius = 4): string {
  if (bar.height <= 0) {
    return '';
  }
  const r = Math.min(radius, bar.width / 2, bar.height);
  const right = bar.x + bar.width;
  const bottom = bar.y + bar.height;
  return [
    `M${round(bar.x)} ${round(bottom)}`,
    `L${round(bar.x)} ${round(bar.y + r)}`,
    `Q${round(bar.x)} ${round(bar.y)} ${round(bar.x + r)} ${round(bar.y)}`,
    `L${round(right - r)} ${round(bar.y)}`,
    `Q${round(right)} ${round(bar.y)} ${round(right)} ${round(bar.y + r)}`,
    `L${round(right)} ${round(bottom)}`,
    'Z',
  ].join(' ');
}
