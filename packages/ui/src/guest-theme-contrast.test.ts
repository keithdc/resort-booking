/**
 * @file packages/ui/src/guest-theme-contrast.test.ts
 * @shared Guest theme contrast (WCAG 2.2 AA, docs/21-accessibility.md)
 */

import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast';
import { createAppTheme } from './create-app-theme';

const theme = createAppTheme('guest');
const { palette } = theme;
const PAGE = palette.background.default;
const PAPER = palette.background.paper;
const FIELD_BORDER = '#878787';
const WHITE = '#ffffff';

/** [name, foreground, background, minimum ratio] */
const PAIRS: ReadonlyArray<readonly [string, string, string, number]> = [
  ['body text on paper', palette.text.primary, PAPER, 4.5],
  ['secondary text on page', palette.text.secondary, PAGE, 4.5],
  ['primary as text on paper', palette.primary.main, PAPER, 4.5],
  ['white on primary button', WHITE, palette.primary.main, 4.5],
  ['secondary (prices, links) on paper', palette.secondary.main, PAPER, 4.5],
  ['secondary (prices, links) on page', palette.secondary.main, PAGE, 4.5],
  ['white on secondary button', WHITE, palette.secondary.main, 4.5],
  ['white on success', WHITE, palette.success.main, 4.5],
  ['success as text on paper', palette.success.main, PAPER, 4.5],
  ['white on info', WHITE, palette.info.main, 4.5],
  ['info as text on paper', palette.info.main, PAPER, 4.5],
  ['white on warning', WHITE, palette.warning.main, 4.5],
  ['warning as text on paper', palette.warning.main, PAPER, 4.5],
  ['focus ring (primary) on page', palette.primary.main, PAGE, 3],
  ['text field border on paper', FIELD_BORDER, PAPER, 3],
  ['text field border on page', FIELD_BORDER, PAGE, 3],
];

describe('guest theme contrast', () => {
  it.each(PAIRS.map((pair) => [pair[0], pair] as const))('%s is readable', (_name, [, foreground, background, minimum]) => {
    expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(minimum);
  });

  it('draws the field border from the same colour the test checks', () => {
    const border = theme.components?.MuiOutlinedInput?.styleOverrides?.notchedOutline;
    expect(border).toMatchObject({ borderColor: FIELD_BORDER });
  });
});
