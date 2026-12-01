// @vitest-environment jsdom
/**
 * @file apps/admin/src/features/identity/components/reset-password-page.test.tsx
 * @feature identity
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/shared/services/api-client';
import { ResetPasswordPage } from './reset-password-page';

const api = vi.hoisted(() => ({
  fetchPasswordResetPreview: vi.fn<(token: string) => Promise<{ email: string }>>(),
  completePasswordReset: vi.fn<(body: { token: string; password: string }) => Promise<{ reset: true }>>(),
}));
vi.mock('../services/password-reset-api', () => ({ fetchPasswordResetPreview: api.fetchPasswordResetPreview, completePasswordReset: api.completePasswordReset }));
vi.mock('@/features/configuration', async () => ({
  NewPasswordField: (await import('@/features/configuration/components/new-password-field')).NewPasswordField,
}));

const TOKEN = 'd'.repeat(64);
const GOOD = 'Correct-Horse-9';

async function fillAndSubmit(password = GOOD, confirm = GOOD): Promise<void> {
  await screen.findByRole('heading', { level: 1, name: 'Reset your password' });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  fireEvent.change(screen.getByLabelText(/Confirm password/), { target: { value: confirm } });
  fireEvent.click(screen.getByRole('button', { name: 'Set new password' }));
}

describe('ResetPasswordPage', () => {
  beforeEach(() => {
    api.fetchPasswordResetPreview.mockReset();
    api.completePasswordReset.mockReset();
    api.fetchPasswordResetPreview.mockResolvedValue({ email: 'ada@example.com' });
    api.completePasswordReset.mockResolvedValue({ reset: true });
    window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);
  });
  afterEach(cleanup);

  it('reads the token after the #, takes it out of the address bar, and shows only the password and its confirmation', async () => {
    render(<ResetPasswordPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Reset your password' })).toBeTruthy();
    expect(api.fetchPasswordResetPreview).toHaveBeenCalledWith(TOKEN);
    expect(window.location.hash).toBe('');
    expect(window.location.pathname).toBe('/reset-password');
    expect(window.location.href).not.toContain(TOKEN);
    expect(screen.getByText('ada@example.com')).toBeTruthy();
    expect(screen.getByLabelText('Password')).toBeTruthy();
    expect(screen.getByLabelText(/Confirm password/)).toBeTruthy();
    expect(screen.queryByLabelText(/name/i)).toBeNull();
  });

  it('keeps the button off until every rule is met and the two passwords match', async () => {
    render(<ResetPasswordPage />);
    await screen.findByRole('heading', { level: 1, name: 'Reset your password' });
    const submit = screen.getByRole('button', { name: 'Set new password' }) as HTMLButtonElement;

    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'short' } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: GOOD } });
    fireEvent.change(screen.getByLabelText(/Confirm password/), { target: { value: `${GOOD}x` } });
    expect(submit.disabled).toBe(true);
    expect(screen.getByText('The passwords do not match')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Confirm password/), { target: { value: GOOD } });
    expect(submit.disabled).toBe(false);
  });

  it('sends the token and the password in the body and says the password changed and everyone was signed out', async () => {
    render(<ResetPasswordPage />);
    await fillAndSubmit();

    expect(await screen.findByRole('heading', { level: 1, name: 'Password changed' })).toBeTruthy();
    expect(api.completePasswordReset).toHaveBeenCalledWith({ token: TOKEN, password: GOOD });
    expect(screen.getByText(/signed out everywhere/)).toBeTruthy();
    expect(screen.getByText(/two-step verification, sign-in will still ask for your code/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to sign in' }).getAttribute('href')).toBe('/login');
  });

  it('shows the "not valid" page, with a way to ask again, for a link that no longer works', async () => {
    api.fetchPasswordResetPreview.mockRejectedValue(new ApiRequestError('This link is not valid any more.', 404, { code: 'PASSWORD_RESET_INVALID' }));
    render(<ResetPasswordPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'This link is not valid' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Send me a new link' }).getAttribute('href')).toBe('/forgot-password');
  });

  it.each([
    ['no token at all', '/reset-password'],
    ['a token that is not 64 hex characters', '/reset-password#token=abc'],
    ['an older path-shaped link', `/reset-password/${TOKEN}`],
  ])('shows the "not valid" page without calling the API for %s', async (_label, address) => {
    window.history.replaceState(null, '', address);
    render(<ResetPasswordPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'This link is not valid' })).toBeTruthy();
    expect(api.fetchPasswordResetPreview).not.toHaveBeenCalled();
  });

  it('switches to the "not valid" page when the link was used a moment ago, and shows a weak-password message in place', async () => {
    api.completePasswordReset.mockRejectedValueOnce(new ApiRequestError('Choose a stronger password.', 400, { code: 'PASSWORD_TOO_WEAK', problems: ['Use at least 10 characters'] }));
    render(<ResetPasswordPage />);
    await fillAndSubmit();
    expect((await screen.findByRole('alert')).textContent).toContain('Choose a stronger password');

    api.completePasswordReset.mockRejectedValueOnce(new ApiRequestError('This link is not valid any more.', 404, { code: 'PASSWORD_RESET_INVALID' }));
    fireEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'This link is not valid' })).toBeTruthy());
  });
});
