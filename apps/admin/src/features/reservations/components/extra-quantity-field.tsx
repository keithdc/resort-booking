/**
 * @file apps/admin/src/features/reservations/components/extra-quantity-field.tsx
 * @feature reservations
 * @dependencies utils/new-booking — the quantity limit
 */

'use client';

import { TextField } from '@mui/material';
import { useState } from 'react';
import { NEW_BOOKING_MAX_EXTRA_QUANTITY } from '../utils/new-booking';

interface ExtraQuantityFieldProps {
  name: string;
  quantity: number;
  onChange: (quantity: number) => void;
}

/**
 * Whole-number quantity that can be emptied with Backspace while typing.
 * A valid number is passed up at once; an empty field shows as 1 again when it loses focus.
 */
export function ExtraQuantityField({ name, quantity, onChange }: ExtraQuantityFieldProps): React.JSX.Element {
  const [text, setText] = useState<string | null>(null);
  return (
    <TextField
      label="How many"
      type="number"
      size="small"
      value={text ?? quantity}
      onChange={(event): void => {
        const typed = event.target.value;
        setText(typed);
        const parsed = Number.parseInt(typed, 10);
        if (Number.isInteger(parsed) && parsed >= 1) {
          onChange(Math.min(parsed, NEW_BOOKING_MAX_EXTRA_QUANTITY));
        }
      }}
      onBlur={(): void => setText(null)}
      slotProps={{
        htmlInput: { min: 1, max: NEW_BOOKING_MAX_EXTRA_QUANTITY, 'aria-label': `How many ${name}` },
        inputLabel: { shrink: true },
      }}
      sx={{ width: 96, flexShrink: 0 }}
    />
  );
}
