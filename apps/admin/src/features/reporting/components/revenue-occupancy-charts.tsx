/**
 * @file apps/admin/src/features/reporting/components/revenue-occupancy-charts.tsx
 * @feature reporting
 * @dependencies chart-geometry, report-chart
 */

'use client';

import { alpha, Box, Divider, Paper, Typography, useTheme } from '@mui/material';
import { useState } from 'react';
import { usePhoneLayout } from '@/shared/hooks/use-compact-layout';
import { formatCents } from '@/shared/utils/money';
import {
  areaPath,
  barPath,
  linePath,
  occupancyGeometry,
  revenueGeometry,
  type ChartArea,
} from '../utils/chart-geometry';
import type { ChartBucket } from '../utils/report-chart';

// Both charts share the left and right margins, so one day sits at the same x in each.
const REVENUE_AREA: ChartArea = { width: 800, height: 210, left: 64, right: 12, top: 26, bottom: 28 };
const OCCUPANCY_AREA: ChartArea = { width: 800, height: 160, left: 64, right: 12, top: 22, bottom: 28 };
/** Phone: drawn at about the screen's own width so the text stays readable and nothing scrolls sideways. */
const PHONE_REVENUE_AREA: ChartArea = { width: 330, height: 190, left: 52, right: 8, top: 24, bottom: 26 };
const PHONE_OCCUPANCY_AREA: ChartArea = { width: 330, height: 140, left: 52, right: 8, top: 20, bottom: 26 };

const VISUALLY_HIDDEN = {
  border: 0,
  clip: 'rect(0 0 0 0)',
  height: '1px',
  margin: '-1px',
  overflow: 'hidden',
  padding: 0,
  position: 'absolute',
  whiteSpace: 'nowrap',
  width: '1px',
} as const;

interface RevenueOccupancyChartsProps {
  buckets: ChartBucket[];
  currencyCode: string;
  onSelect: (bucket: ChartBucket) => void;
}

/** "600,00 €" reads "600 €" on an axis; an amount with cents keeps them. */
function plainMoney(cents: number, currencyCode: string): string {
  return formatCents(cents, currencyCode).replace(/[.,]00(?!\d)/, '');
}

/**
 * Two small charts for the same days, one under the other, each on its own simple scale: revenue as thin columns, and
 * how full the stays were as a soft line. Not one chart with two scales, which invents links between bars and line that
 * are not in the numbers. Hover or focus a day to see it in both and read its figures; click it (or press Enter) to
 * open the bookings behind it. A hidden table repeats every number for screen readers.
 */
export function RevenueOccupancyCharts({ buckets, currencyCode, onSelect }: RevenueOccupancyChartsProps): React.JSX.Element {
  const theme = useTheme();
  const phone = usePhoneLayout();
  const [hover, setHover] = useState<number | null>(null);
  const revenueArea = phone ? PHONE_REVENUE_AREA : REVENUE_AREA;
  const occupancyArea = phone ? PHONE_OCCUPANCY_AREA : OCCUPANCY_AREA;
  const revenue = revenueGeometry(buckets, revenueArea);
  const occupancy = occupancyGeometry(buckets, occupancyArea);
  // The same colours as the Revenue and Occupancy cards above, so a colour means the same thing everywhere.
  const revenueColor = theme.palette.success.main;
  const occupancyColor = theme.palette.info.main;
  const gridColor = theme.palette.divider;
  const textColor = theme.palette.text.secondary;
  const inkColor = theme.palette.text.primary;
  const surface = theme.palette.background.paper;
  const bandColor = theme.palette.action.hover;
  const fontSize = phone ? 11 : 12;
  const labelEvery = Math.max(1, Math.ceil(buckets.length / (phone ? 7 : 16)));
  const unit = buckets.every((bucket: ChartBucket): boolean => bucket.dates.length === 1) ? 'day' : 'month';
  const hovered = hover === null ? null : (buckets[hover] ?? null);
  const hoveredCenter = hover === null ? null : (revenue.bars[hover]?.centerX ?? null);
  const hoverPercent = hoveredCenter === null ? 0 : (hoveredCenter / revenueArea.width) * 100;

  const best = revenue.peakIndex === null ? null : (buckets[revenue.peakIndex] ?? null);
  const fullest = occupancy.peakIndex === null ? null : (buckets[occupancy.peakIndex] ?? null);

  const slotEvents = (index: number): { onPointerEnter: () => void; onPointerLeave: () => void; onClick: () => void } => ({
    onPointerEnter: (): void => setHover(index),
    onPointerLeave: (): void => setHover(null),
    onClick: (): void => {
      const bucket = buckets[index];
      if (bucket !== undefined) {
        onSelect(bucket);
      }
    },
  });

  return (
    <Paper elevation={1} sx={{ p: { xs: 2, md: 3 }, borderRadius: 2, breakInside: 'avoid' }}>
      <Box sx={{ position: 'relative' }}>
        <ChartTitle
          color={revenueColor}
          title="Revenue"
          note={best === null ? null : `Best ${unit}: ${best.title} · ${plainMoney(best.revenueCents, currencyCode)}`}
        />
        <Box
          sx={{
            // No inline `outline: none` on the columns: an inline style would beat this rule and hide the ring.
            '& g[role="button"]:focus-visible': { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: 2, borderRadius: 4 },
          }}
        >
          <svg
            viewBox={`0 0 ${String(revenueArea.width)} ${String(revenueArea.height)}`}
            role="group"
            aria-label={`Revenue for each ${unit}, ${String(buckets.length)} ${buckets.length === 1 ? 'column' : 'columns'}`}
            style={{ width: '100%', height: 'auto', display: 'block' }}
          >
            {revenue.ticks.map((cents: number): React.JSX.Element => {
              const y = revenue.ceilingCents === 0 ? revenue.box.bottom : revenue.box.bottom - (cents / revenue.ceilingCents) * revenue.box.height;
              return (
                <g key={cents}>
                  <line x1={revenue.box.left} x2={revenue.box.right} y1={y} y2={y} stroke={gridColor} strokeWidth={1} />
                  <text x={revenue.box.left - 10} y={y + 4} textAnchor="end" fontSize={fontSize} fill={textColor}>
                    {plainMoney(cents, currencyCode)}
                  </text>
                </g>
              );
            })}
            {hover === null || revenue.bars[hover] === undefined ? null : (
              <rect
                x={revenue.bars[hover].slotX}
                y={revenue.box.top}
                width={revenue.bars[hover].slotWidth}
                height={revenue.box.height}
                rx={4}
                fill={bandColor}
              />
            )}
            {revenue.bars.map((bar, index: number): React.JSX.Element => (
              <path key={bar.key} d={barPath(bar)} fill={revenueColor} opacity={hover === null || hover === index ? 1 : 0.4} />
            ))}
            {best === null || revenue.peakIndex === null || revenue.bars[revenue.peakIndex] === undefined ? null : (
              <text
                x={Math.min(revenue.box.right - 24, Math.max(revenue.box.left + 24, revenue.bars[revenue.peakIndex]?.centerX ?? 0))}
                y={(revenue.bars[revenue.peakIndex]?.y ?? 0) - 8}
                textAnchor="middle"
                fontSize={fontSize}
                fontWeight={600}
                fill={inkColor}
                stroke={surface}
                strokeWidth={4}
                strokeLinejoin="round"
                paintOrder="stroke"
              >
                {plainMoney(best.revenueCents, currencyCode)}
              </text>
            )}
            {buckets.map((bucket: ChartBucket, index: number): React.JSX.Element | null =>
              index % labelEvery === 0 ? (
                <text key={bucket.key} x={revenue.bars[index]?.centerX ?? 0} y={revenueArea.height - 8} textAnchor="middle" fontSize={fontSize} fill={textColor}>
                  {bucket.label}
                </text>
              ) : null,
            )}
            {revenue.bars.map((bar, index: number): React.JSX.Element => {
              const bucket = buckets[index];
              return (
                <g
                  key={bar.key}
                  role="button"
                  tabIndex={0}
                  aria-label={`${bucket?.title ?? ''}: revenue ${formatCents(bucket?.revenueCents ?? 0, currencyCode)}, occupancy ${String(bucket?.occupancyPercent ?? 0)}%. Open the bookings.`}
                  style={{ cursor: 'pointer' }}
                  {...slotEvents(index)}
                  onFocus={(): void => setHover(index)}
                  onBlur={(): void => setHover(null)}
                  onKeyDown={(event): void => {
                    if ((event.key === 'Enter' || event.key === ' ') && bucket !== undefined) {
                      event.preventDefault();
                      onSelect(bucket);
                    }
                  }}
                >
                  <rect x={bar.slotX} y={revenue.box.top} width={bar.slotWidth} height={revenue.box.height + revenueArea.bottom} fill="transparent" />
                </g>
              );
            })}
          </svg>
        </Box>

        <Divider sx={{ my: 2 }} />

        <ChartTitle
          color={occupancyColor}
          title="Occupancy"
          note={fullest === null ? null : `Fullest ${unit}: ${fullest.title} · ${String(fullest.occupancyPercent)}%`}
        />
        <svg
          viewBox={`0 0 ${String(occupancyArea.width)} ${String(occupancyArea.height)}`}
          role="group"
          aria-label={`Occupancy for each ${unit}, the share of your stays that were booked`}
          style={{ width: '100%', height: 'auto', display: 'block' }}
        >
          {[0, 50, 100].map((percent: number): React.JSX.Element => {
            const y = occupancy.box.bottom - (percent / 100) * occupancy.box.height;
            return (
              <g key={percent}>
                <line x1={occupancy.box.left} x2={occupancy.box.right} y1={y} y2={y} stroke={gridColor} strokeWidth={1} />
                <text x={occupancy.box.left - 10} y={y + 4} textAnchor="end" fontSize={fontSize} fill={textColor}>
                  {String(percent)}%
                </text>
              </g>
            );
          })}
          {hover === null || revenue.bars[hover] === undefined ? null : (
            <rect
              x={revenue.bars[hover].slotX}
              y={occupancy.box.top}
              width={revenue.bars[hover].slotWidth}
              height={occupancy.box.height}
              rx={4}
              fill={bandColor}
            />
          )}
          {occupancy.points.length > 1 ? (
            <path d={areaPath(occupancy.points, occupancy.box.bottom)} fill={alpha(occupancyColor, 0.1)} stroke="none" />
          ) : null}
          {occupancy.points.length > 1 ? (
            <path d={linePath(occupancy.points)} fill="none" stroke={occupancyColor} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          ) : null}
          {occupancy.peakIndex === null || fullest === null ? null : (
            <>
              <Dot x={occupancy.points[occupancy.peakIndex]?.x ?? 0} y={occupancy.points[occupancy.peakIndex]?.y ?? 0} color={occupancyColor} surface={surface} />
              <text
                x={Math.min(occupancy.box.right - 18, Math.max(occupancy.box.left + 18, occupancy.points[occupancy.peakIndex]?.x ?? 0))}
                y={(occupancy.points[occupancy.peakIndex]?.y ?? 0) - 12}
                textAnchor="middle"
                fontSize={fontSize}
                fontWeight={600}
                fill={inkColor}
                stroke={surface}
                strokeWidth={4}
                strokeLinejoin="round"
                paintOrder="stroke"
              >
                {String(fullest.occupancyPercent)}%
              </text>
            </>
          )}
          {hover === null || occupancy.points[hover] === undefined || hover === occupancy.peakIndex ? null : (
            <Dot x={occupancy.points[hover].x} y={occupancy.points[hover].y} color={occupancyColor} surface={surface} />
          )}
          {buckets.map((bucket: ChartBucket, index: number): React.JSX.Element | null =>
            index % labelEvery === 0 ? (
              <text key={bucket.key} x={occupancy.points[index]?.x ?? 0} y={occupancyArea.height - 8} textAnchor="middle" fontSize={fontSize} fill={textColor}>
                {bucket.label}
              </text>
            ) : null,
          )}
          {revenue.bars.map((bar, index: number): React.JSX.Element => (
            // Pointer only: the keyboard way into each day is the column in the revenue chart above, so there is one tab stop per day.
            <rect
              key={bar.key}
              x={bar.slotX}
              y={occupancy.box.top}
              width={bar.slotWidth}
              height={occupancy.box.height + occupancyArea.bottom}
              fill="transparent"
              aria-hidden
              style={{ cursor: 'pointer' }}
              {...slotEvents(index)}
            />
          ))}
        </svg>

        {hovered === null ? null : (
          <Paper
            elevation={4}
            role="tooltip"
            sx={{
              position: 'absolute',
              top: 40,
              left: `${String(hoverPercent)}%`,
              transform: hoverPercent < 22 ? 'none' : hoverPercent > 78 ? 'translateX(-100%)' : 'translateX(-50%)',
              px: 1.5,
              py: 1,
              borderRadius: 2,
              minWidth: 148,
              pointerEvents: 'none',
              zIndex: 1,
            }}
          >
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
              {hovered.title}
            </Typography>
            <TooltipRow color={revenueColor} value={plainMoney(hovered.revenueCents, currencyCode)} label="revenue" />
            <TooltipRow color={occupancyColor} value={`${String(hovered.occupancyPercent)}%`} label="full" />
          </Paper>
        )}
      </Box>
      <Box component="table" sx={VISUALLY_HIDDEN}>
        <caption>{`Revenue and occupancy for each ${unit} shown in the charts`}</caption>
        <thead>
          <tr>
            <th scope="col">Period</th>
            <th scope="col">Revenue</th>
            <th scope="col">Occupancy</th>
          </tr>
        </thead>
        <tbody>
          {buckets.map((bucket: ChartBucket): React.JSX.Element => (
            <tr key={bucket.key}>
              <th scope="row">{bucket.title}</th>
              <td>{formatCents(bucket.revenueCents, currencyCode)}</td>
              <td>{String(bucket.occupancyPercent)}%</td>
            </tr>
          ))}
        </tbody>
      </Box>
    </Paper>
  );
}

interface ChartTitleProps {
  color: string;
  title: string;
  note: string | null;
}

/** What the chart shows, with a small dot of its colour; the best or fullest day on the right. The text stays in the text colour. */
function ChartTitle({ color, title, note }: ChartTitleProps): React.JSX.Element {
  return (
    <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 2, rowGap: 0.25, flexWrap: 'wrap', mb: 1 }}>
      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
        <Box aria-hidden sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: color }} />
        <Typography variant="subtitle2" component="h4">
          {title}
        </Typography>
      </Box>
      {note === null ? null : (
        <Typography variant="caption" color="text.secondary">
          {note}
        </Typography>
      )}
    </Box>
  );
}

interface DotProps {
  x: number;
  y: number;
  color: string;
  surface: string;
}

/** A line's marker: filled, with a ring in the card colour so it stays clear where it meets the line. */
function Dot({ x, y, color, surface }: DotProps): React.JSX.Element {
  return (
    <g>
      <circle cx={x} cy={y} r={6} fill={surface} />
      <circle cx={x} cy={y} r={4} fill={color} />
    </g>
  );
}

interface TooltipRowProps {
  color: string;
  value: string;
  label: string;
}

/** The value leads and the name follows; a short stroke of the colour keys it, not a box. */
function TooltipRow({ color, value, label }: TooltipRowProps): React.JSX.Element {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, lineHeight: 1.6 }}>
      <Box aria-hidden sx={{ width: 12, height: 3, borderRadius: 1, bgcolor: color, flexShrink: 0 }} />
      <Typography variant="body2" component="span" sx={{ fontWeight: 600 }}>
        {value}
      </Typography>
      <Typography variant="caption" component="span" color="text.secondary">
        {label}
      </Typography>
    </Box>
  );
}
