/**
 * @file apps/web/src/shared/components/stay-date-picker.tsx
 * @shared Guest check-in picker that disables past and booked days
 * @dependencies @mui/x-date-pickers, dayjs, disabled-dates, responsive utils
 */

'use client';

import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import type { DateRange } from '@resort-booking/shared-types';
import dayjs, { type Dayjs } from 'dayjs';
import { useMemo } from 'react';
import { useCompactScreen } from '../hooks/use-compact-screen';
import { isCheckInDisabled, isDayUnavailable } from '../utils/disabled-dates';
import { DESKTOP_PICKER_MEDIA_QUERY } from '../utils/responsive';

const ISO_FORMAT = 'YYYY-MM-DD';

/** Class on booked days. Past days are greyed out without it. */
export const BOOKED_DAY_CLASS = 'stay-date-picker-booked';

// Diagonal slash through the day number so "booked" is visible, not just greyed out.
const BOOKED_DAY_SX = {
  position: 'relative',
  '&::after': {
    content: '""',
    position: 'absolute',
    // 20% shorter than the day cell so the slash sits inside the number, not edge to edge.
    inset: '10%',
    borderRadius: '50%',
    pointerEvents: 'none',
    background:
      'linear-gradient(to top right, transparent calc(50% - 1px), currentColor calc(50% - 1px), currentColor calc(50% + 1px), transparent calc(50% + 1px))',
  },
} as const;

// Phone calendar: stretch to the screen and give every day a 44px target.
const COMPACT_CALENDAR_SX = {
  '& .MuiDateCalendar-root': { width: '100%', maxWidth: 420, height: 'auto', mx: 'auto' },
  '& .MuiPickersDay-root': { width: 44, height: 44, fontSize: '1rem' },
  '& .MuiDayCalendar-weekDayLabel': { width: 44, height: 44, fontSize: '0.875rem' },
  '& .MuiDayCalendar-header, & .MuiDayCalendar-weekContainer': { justifyContent: 'space-around' },
  // OK / Cancel stay in a row at the bottom of the screen (the shared dialog rule would stack them).
  '& .MuiPickersLayout-actionBar': {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    padding: '8px 16px calc(8px + env(safe-area-inset-bottom))',
  },
  '@media (max-width:599.95px)': {
    flex: 1,
    height: 'auto',
    gridTemplateRows: 'auto 1fr auto',
  },
} as const;

export interface StayDatePickerProps {
  label: string;
  /** YYYY-MM-DD, or empty when nothing is chosen. */
  value: string;
  /** Called with YYYY-MM-DD, or empty when the guest clears the field. */
  onChange: (isoDate: string) => void;
  /** Ranges from the availability API. Their end day stays pickable. */
  unavailable: readonly DateRange[];
  /** Property-local today as YYYY-MM-DD. Earlier days are disabled. */
  todayIso: string;
  /** Fires when the calendar opens so the caller can refetch booked dates. */
  onOpen?: () => void;
}

/**
 * Check-in date field. It brings its own date-library setup so nothing global has to load it.
 * Pages use `StayDateField` (the on-demand version) rather than importing this directly.
 * The API supplies the booked ranges; Nest still validates every quote.
 */
export function StayDatePicker({
  label,
  value,
  onChange,
  unavailable,
  todayIso,
  onOpen,
}: StayDatePickerProps): React.JSX.Element {
  // Stable object per date string. A new Dayjs on every render (the checkout form ticks each
  // second) makes the open calendar snap back to the selected month.
  const selected = useMemo((): Dayjs | null => (value === '' ? null : dayjs(value)), [value]);
  const compact = useCompactScreen();
  const minDate = useMemo((): Dayjs => dayjs(todayIso), [todayIso]);
  return (
    <LocalizationProvider dateAdapter={AdapterDayjs}>
    <DatePicker
      // Popup calendar only on a wide screen with a mouse; touch screens get a dialog (full-screen on a phone).
      desktopModeMediaQuery={DESKTOP_PICKER_MEDIA_QUERY}
      label={label}
      value={selected}
      format="DD/MM/YYYY"
      minDate={minDate}
      shouldDisableDate={(day: Dayjs): boolean =>
        isCheckInDisabled(unavailable, day.format(ISO_FORMAT), todayIso)
      }
      onChange={(next: Dayjs | null): void => {
        if (next === null) {
          onChange('');
          return;
        }
        // Typing a partial date yields an invalid value; wait for a complete one.
        if (next.isValid()) {
          onChange(next.format(ISO_FORMAT));
        }
      }}
      {...(onOpen === undefined ? {} : { onOpen })}
      slotProps={{
        // Touch dialog: a phone gets the whole screen so the month grid has room for 44px days.
        dialog: { fullScreen: compact, sx: compact ? { '& .MuiDialogContent-root': { display: 'flex', flexDirection: 'column' } } : {} },
        layout: compact ? { sx: COMPACT_CALENDAR_SX } : {},
        textField: {
          fullWidth: true,
          required: true,
          // Wide enough for DD/MM/YYYY plus the calendar icon; narrower clips the day.
          sx: { minWidth: 190, '& .MuiInputBase-root': { height: 56 } },
        },
        field: { clearable: true },
        // The slash is only visual: the label says "booked" so a screen reader gives the reason, not just "dimmed".
        day: (state): { className?: string; sx?: typeof BOOKED_DAY_SX; 'aria-label'?: string } =>
          isDayUnavailable(unavailable, state.day.format(ISO_FORMAT))
            ? { className: BOOKED_DAY_CLASS, sx: BOOKED_DAY_SX, 'aria-label': `${state.day.format('dddd D MMMM YYYY')}, booked` }
            : {},
      }}
    />
    </LocalizationProvider>
  );
}
