/**
 * @file apps/admin/src/shared/components/search-field.tsx
 * @shared The search box of a list: a search icon, and a clear (X) button once something is typed
 * @dependencies MUI
 */

'use client';

import ClearIcon from '@mui/icons-material/Clear';
import SearchIcon from '@mui/icons-material/Search';
import { IconButton, InputAdornment, TextField, type SxProps, type Theme } from '@mui/material';
import { useRef } from 'react';

interface SearchFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  fullWidth?: boolean;
  sx?: SxProps<Theme>;
}

/**
 * One search box for every list, so they look and behave alike. The X appears once there is text, empties the box and
 * puts the cursor back in it, ready for the next search.
 */
export function SearchField({ label, value, onChange, placeholder, fullWidth = false, sx }: SearchFieldProps): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <TextField
      size="small"
      label={label}
      placeholder={placeholder}
      value={value}
      fullWidth={fullWidth}
      onChange={(event): void => onChange(event.target.value)}
      inputRef={inputRef}
      sx={sx}
      slotProps={{
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon fontSize="small" aria-hidden />
            </InputAdornment>
          ),
          endAdornment:
            value === '' ? null : (
              <InputAdornment position="end">
                <IconButton
                  size="small"
                  aria-label="Clear search"
                  onClick={(): void => {
                    onChange('');
                    inputRef.current?.focus();
                  }}
                >
                  <ClearIcon fontSize="small" />
                </IconButton>
              </InputAdornment>
            ),
        },
      }}
    />
  );
}
