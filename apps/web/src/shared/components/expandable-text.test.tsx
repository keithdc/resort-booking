// @vitest-environment jsdom
/**
 * @file apps/web/src/shared/components/expandable-text.test.tsx
 * @shared
 */

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { ExpandableText } from './expandable-text';

describe('ExpandableText', () => {
  afterEach(cleanup);

  it('has no button for a short text', () => {
    render(<ExpandableText text="A short line." />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers Show more for a long text and toggles it', async () => {
    render(<ExpandableText text={'A long description. '.repeat(30)} />);
    const button = screen.getByRole('button', { name: 'Show more' });
    expect(button.getAttribute('aria-expanded')).toBe('false');

    await userEvent.click(button);

    expect(screen.getByRole('button', { name: 'Show less' }).getAttribute('aria-expanded')).toBe('true');
  });
});
