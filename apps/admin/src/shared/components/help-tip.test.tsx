// @vitest-environment jsdom
/**
 * @file apps/admin/src/shared/components/help-tip.test.tsx
 * @shared The "?" beside a column header
 */

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HelpTip } from './help-tip';

describe('HelpTip', () => {
  afterEach(cleanup);

  it('is a button named after what it explains, and shows the explanation on hover', async () => {
    render(<HelpTip label="What does Active mean?">Switched on, guests can get it.</HelpTip>);

    const help = screen.getByRole('button', { name: 'What does Active mean?' });
    await userEvent.hover(help);

    expect((await screen.findByRole('tooltip')).textContent).toBe('Switched on, guests can get it.');
  });

  it('shows the explanation to a keyboard user who tabs to it', async () => {
    render(<HelpTip label="What does Promoted mean?">Shown on the website.</HelpTip>);

    await userEvent.tab();

    expect((await screen.findByRole('tooltip')).textContent).toBe('Shown on the website.');
  });

  it('does not trigger what is around it when pressed', async () => {
    const outer = vi.fn();
    render(
      <div onClick={outer}>
        <HelpTip label="What does Active mean?">Explained.</HelpTip>
      </div>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'What does Active mean?' }));

    expect(outer).not.toHaveBeenCalled();
  });
});
