// @vitest-environment jsdom
/**
 * @file apps/admin/src/features/identity/components/forgot-password-page.test.tsx
 * @feature identity
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/shared/services/api-client';
import { ForgotPasswordPage } from './forgot-password-page';

const api = vi.hoisted(() => ({ requestPasswordReset: vi.fn<(email: string) => Promise<{ requested: true }>>() }));
vi.mock('../services/password-reset-api', () => ({ requestPasswordReset: api.requestPasswordReset }));

describe('ForgotPasswordPage', () => {
  beforeEach(() => {
    api.requestPasswordReset.mockReset();
    api.requestPasswordReset.mockResolvedValue({ requested: true });
  });
  afterEach(cleanup);

  it('asks for the email and keeps the button off until it is a valid address', () => {
    render(<ForgotPasswordPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Forgot your password?' })).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Send reset link' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'ada@example.com' } });
    expect(send.disabled).toBe(false);
  });

  it('sends the trimmed address and shows the same answer whatever the address is', async () => {
    render(<ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: ' ada@example.com ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Check your email' })).toBeTruthy();
    expect(api.requestPasswordReset).toHaveBeenCalledWith('ada@example.com');
    expect(screen.getByText('If that address has an account, we have sent a link to choose a new password.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to sign in' }).getAttribute('href')).toBe('/login');
  });

  it('tells a network that asks too often to wait, with the server\'s own message', async () => {
    api.requestPasswordReset.mockRejectedValue(new ApiRequestError('Too many reset requests from this network. Please try again later.', 429, { code: 'PASSWORD_RESET_RATE_LIMITED' }));
    render(<ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'ada@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Too many reset requests');
  });

  it('shows a plain message (and no hint about accounts) when the request cannot be sent', async () => {
    api.requestPasswordReset.mockRejectedValue(new Error('network'));
    render(<ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'ada@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('We could not send the request'));
    expect(screen.queryByRole('heading', { level: 1, name: 'Check your email' })).toBeNull();
  });
});
