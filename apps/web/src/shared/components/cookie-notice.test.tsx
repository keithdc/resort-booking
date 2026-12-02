// @vitest-environment jsdom
/**
 * @file apps/web/src/shared/components/cookie-notice.test.tsx
 * @shared Guest cookie notice
 */

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COOKIE_NOTICE_KEY, CookieNotice } from './cookie-notice';

describe('CookieNotice', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows on a first visit, saying plainly that only needed cookies are used and nothing tracks the visitor', () => {
    render(<CookieNotice />);

    const notice = screen.getByRole('region', { name: 'Cookie notice' });
    expect(notice.textContent).toContain('only the cookies and device storage it needs to work');
    expect(notice.textContent).toContain('no tracking or advertising cookies');
  });

  it('goes away on OK and is not shown again on the next visit', async () => {
    const { unmount } = render(<CookieNotice />);

    await userEvent.click(screen.getByRole('button', { name: 'OK, got it' }));

    expect(screen.queryByRole('region', { name: 'Cookie notice' })).toBeNull();
    expect(window.localStorage.getItem(COOKIE_NOTICE_KEY)).toBe('seen');
    unmount();
    render(<CookieNotice />);
    expect(screen.queryByRole('region', { name: 'Cookie notice' })).toBeNull();
  });

  it('shows again when the notice was changed (a different version key)', () => {
    window.localStorage.setItem('cookie-notice-v0', 'seen');

    render(<CookieNotice />);

    expect(screen.getByRole('region', { name: 'Cookie notice' })).toBeTruthy();
  });

  it('still works when the browser blocks storage: shown, and OK hides it for this visit', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    render(<CookieNotice />);

    await userEvent.click(screen.getByRole('button', { name: 'OK, got it' }));

    expect(screen.queryByRole('region', { name: 'Cookie notice' })).toBeNull();
  });
});
