// @vitest-environment jsdom
/**
 * @file packages/ui/src/magicui/marquee.test.tsx
 * @shared Marquee can be stopped and its duplicate copy is not focusable (WCAG 2.2.2, 4.1.2)
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Marquee } from './marquee';

afterEach(cleanup);

describe('Marquee', () => {
  it('has a Pause button that toggles to Play', () => {
    render(
      <Marquee>
        <a href="/a">One</a>
      </Marquee>,
    );
    const button = screen.getByRole('button', { name: 'Pause' });
    expect(button.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(button);
    expect(screen.getByRole('button', { name: 'Play' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('marks the duplicate copy inert and hidden so its links are not second Tab stops', () => {
    const { container } = render(
      <Marquee>
        <a href="/a">One</a>
      </Marquee>,
    );
    const hidden = container.querySelector('[aria-hidden="true"]');
    expect(hidden).not.toBeNull();
    expect(hidden?.hasAttribute('inert')).toBe(true);
    expect(screen.getAllByRole('link', { name: 'One' })).toHaveLength(1);
  });
});
