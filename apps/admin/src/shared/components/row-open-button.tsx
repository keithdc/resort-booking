/**
 * @file apps/admin/src/shared/components/row-open-button.tsx
 * @shared The name in a clickable table row: the keyboard and screen reader way into the same edit the row click opens
 * @dependencies MUI
 */

'use client';

import { ButtonBase } from '@mui/material';
import type { ReactNode } from 'react';

interface RowOpenButtonProps {
  /** The row's name, for the screen reader: "Edit Long stay". */
  label: string;
  onOpen: () => void;
  children: ReactNode;
}

/**
 * Lists on the Property page open their editor when the row is clicked, so they have no Edit button. This is the name of
 * the row as a real button: Tab reaches it and Enter or Space opens the editor, as a click anywhere else in the row does.
 * It looks like plain text; a ring shows when it has the keyboard focus.
 */
export function RowOpenButton({ label, onOpen, children }: RowOpenButtonProps): React.JSX.Element {
  return (
    <ButtonBase
      component="span"
      disableRipple
      aria-label={`Edit ${label}`}
      // The row opens the editor on a click too; stopping here keeps one click from opening it twice.
      onClick={(event): void => {
        event.stopPropagation();
        onOpen();
      }}
      sx={{
        display: 'block',
        font: 'inherit',
        color: 'inherit',
        textAlign: 'left',
        borderRadius: 0.5,
        '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
      }}
    >
      {children}
    </ButtonBase>
  );
}
