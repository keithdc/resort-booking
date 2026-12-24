/**
 * @file axe.ts
 * @shared Runs the axe-core accessibility rules on rendered markup (docs/21-accessibility.md)
 */

import axe from 'axe-core';

/**
 * Returns a readable list of WCAG 2.x A/AA violations in `container`, empty when there are none.
 * Colour contrast is skipped: jsdom has no layout or styles, so it cannot measure it (contrast is tested
 * on the theme colours instead, see packages/ui `guest-theme-contrast.test.ts` and `admin-theme.test.ts`).
 */
export async function a11yViolations(container: Element): Promise<string[]> {
  const result = await axe.run(container, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  return result.violations.map((violation) => {
    const targets = violation.nodes.map((node) => node.target.join(' ')).join(' | ');
    return `${violation.id}: ${violation.help} [${targets}]`;
  });
}
