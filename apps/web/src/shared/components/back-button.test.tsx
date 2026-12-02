// @vitest-environment jsdom
/**
 * @file apps/web/src/shared/components/back-button.test.tsx
 * @shared Guest back navigation
 */

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackButton } from './back-button';

const back = vi.fn();

function setHistory(length: number, referrer: string): void {
  vi.spyOn(window.history, 'length', 'get').mockReturnValue(length);
  vi.spyOn(document, 'referrer', 'get').mockReturnValue(referrer);
}

describe('BackButton', () => {
  beforeEach(() => {
    back.mockClear();
    vi.spyOn(window.history, 'back').mockImplementation(back);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('is a real link to the page above, so it works without script', () => {
    render(<BackButton fallbackHref="/properties" label="Back to properties" />);

    expect(screen.getByRole('link', { name: 'Back to properties' }).getAttribute('href')).toBe('/properties');
  });

  it('goes back to the previous page when it is a page of ours', async () => {
    setHistory(3, window.location.origin + '/search?checkIn=2026-12-20');
    render(<BackButton fallbackHref="/properties" />);

    await userEvent.click(screen.getByRole('link', { name: 'Back' }));

    expect(back).toHaveBeenCalledTimes(1);
  });

  it('goes back when the address was typed (no referrer) and there is history', async () => {
    setHistory(2, '');
    render(<BackButton fallbackHref="/properties" />);

    await userEvent.click(screen.getByRole('link', { name: 'Back' }));

    expect(back).toHaveBeenCalledTimes(1);
  });

  it('does not leave the site: a visitor who came from another site gets the page above', async () => {
    setHistory(4, 'https://www.google.com/');
    render(<BackButton fallbackHref="/properties" />);

    await userEvent.click(screen.getByRole('link', { name: 'Back' }));

    expect(back).not.toHaveBeenCalled();
  });

  it('uses the page above when this is the first page of the tab', async () => {
    setHistory(1, '');
    render(<BackButton fallbackHref="/properties" />);

    await userEvent.click(screen.getByRole('link', { name: 'Back' }));

    expect(back).not.toHaveBeenCalled();
  });
});

describe('BackButton floating on a phone', () => {
  afterEach(cleanup);

  it('keeps the full label for screen readers and the same link', () => {
    render(<BackButton fallbackHref="/properties/alpine-lake" label="Back to Alpine Lake" floatingOnPhone />);

    const link = screen.getByRole('link', { name: 'Back to Alpine Lake' });
    expect(link.getAttribute('href')).toBe('/properties/alpine-lake');
  });
});
