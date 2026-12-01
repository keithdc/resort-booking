/**
 * @file apps/admin/src/features/identity/components/forgot-password-page.tsx
 * @feature identity
 * @dependencies password-reset-api, AuthLayout, EmailField
 */

'use client';

import LockResetOutlinedIcon from '@mui/icons-material/LockResetOutlined';
import MarkEmailReadOutlinedIcon from '@mui/icons-material/MarkEmailReadOutlined';
import { Alert, Button, Stack, Typography } from '@mui/material';
import { EmailField, isValidEmail } from '@resort-booking/ui/contact';
import NextLink from 'next/link';
import { useState, type FormEvent } from 'react';
import { AuthLayout } from '@/shared/components/auth-layout';
import { ApiRequestError } from '@/shared/services/api-client';
import { requestPasswordReset } from '../services/password-reset-api';

/**
 * "Forgot your password?" from the sign-in page, for everyone (admins and employees). The answer is the SAME for every
 * address, so the page never says whether an account exists. A limited network is the only thing that can say "wait".
 */
export function ForgotPasswordPage(): React.JSX.Element {
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await requestPasswordReset(email.trim());
      setSent(true);
    } catch (err: unknown) {
      setError(
        err instanceof ApiRequestError && err.status === 429
          ? err.message
          : 'We could not send the request. Check your connection and try again.',
      );
    } finally {
      setPending(false);
    }
  };

  if (sent) {
    return (
      <AuthLayout icon={<MarkEmailReadOutlinedIcon color="primary" />} title="Check your email">
        <Alert severity="info" sx={{ mb: 2 }}>
          If that address has an account, we have sent a link to choose a new password.
        </Alert>
        <Typography color="text.secondary" sx={{ mb: 1 }}>
          The link works once and stops working after an hour. If you do not see the email, look in your spam folder.
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          Still nothing? Ask an admin of your workspace to reset your access from the Team page.
        </Typography>
        <Button component={NextLink} href="/login" variant="contained" fullWidth>
          Back to sign in
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      icon={<LockResetOutlinedIcon color="primary" />}
      title="Forgot your password?"
      description="Enter the email you sign in with. If it has an account, we will email you a link to choose a new password."
    >
      {error !== null ? (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      ) : null}
      <Stack component="form" spacing={2} onSubmit={(event): void => void onSubmit(event)} noValidate>
        <EmailField label="Email" required value={email} onChange={setEmail} autoComplete="username" />
        <Button type="submit" variant="contained" disabled={pending || !isValidEmail(email.trim())}>
          {pending ? 'Sending…' : 'Send reset link'}
        </Button>
        <Button component={NextLink} href="/login" color="inherit">
          Back to sign in
        </Button>
      </Stack>
    </AuthLayout>
  );
}
