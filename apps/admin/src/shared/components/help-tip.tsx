/**
 * @file apps/admin/src/shared/components/help-tip.tsx
 * @shared A small "?" that explains a column or a field when it is hovered, focused or tapped
 * @dependencies MUI
 */

'use client';

import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import { IconButton, Tooltip } from '@mui/material';

interface HelpTipProps {
  /** What the "?" is about, for the screen reader: "What does Active mean?". */
  label: string;
  /** The explanation, in a sentence or two of plain words. */
  children: string;
}

/**
 * A "?" beside a column header or a label. Hover, keyboard focus or a tap shows the explanation. It is a real button, so
 * Tab reaches it. Pressing it never triggers what is around it (a sortable header, a clickable row).
 */
export function HelpTip({ label, children }: HelpTipProps): React.JSX.Element {
  return (
    <Tooltip title={children} arrow describeChild enterTouchDelay={0} leaveTouchDelay={6000}>
      <IconButton
        size="small"
        aria-label={label}
        onClick={(event): void => event.stopPropagation()}
        sx={{ ml: 0.5, p: 0.25, minWidth: 24, minHeight: 24, color: 'text.secondary', verticalAlign: 'middle' }}
      >
        <HelpOutlineIcon fontSize="inherit" />
      </IconButton>
    </Tooltip>
  );
}
