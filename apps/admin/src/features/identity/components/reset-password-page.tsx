/**
 * @file apps/admin/src/features/identity/components/reset-password-page.tsx
 * @feature identity
 * @dependencies password-reset-api, NewPasswordField (configuration), AuthLayout
 */

'use client';

import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import LinkOffOutlinedIcon from '@mui/icons-material/LinkOffOutlined';
import LockResetOutlinedIcon from '@mui/icons-material/LockResetOutlined';
import { Alert, Box, Button, Skeleton, Stack, Typography } from '@mui/material';
import { validatePassword } from '@resort-booking/ui/password';
import NextLink from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { NewPasswordField } from '@/features/configuration';
import { submitErrorMessage } from '@/features/registration/components/session-errors';
import { AuthLayout } from '@/shared/components/auth-layout';
import { PasswordInput } from '@/shared/components/password-input';
import { ApiRequestError } from '@/shared/services/api-client';
import { completePasswordReset, fetchPasswordResetPreview } from '../services/password-reset-api';

const HASH_TOKEN = /^#token=([0-9a-f]{64})$/;
/** Where the page lives once the token is out of the address bar. */
const CLEAN_PATH = '/reset-password';

/**
 * Reads the token from the address (`/reset-password#token=...`) and removes it from the address bar and the history entry
 * at once, so it is not left on screen, in a bookmark or in a Referer header on the next request.
 */
function takeTokenFromAddress(): string | null {
  const token = HASH_TOKEN.exec(window.location.hash)?.[1] ?? null;
  if (window.location.hash !== '' || window.location.pathname !== CLEAN_PATH) {
    window.history.replaceState(window.history.state, '', CLEAN_PATH);
  }
  return token;
}

type Stage = { state: 'loading' } | { state: 'invalid' } | { state: 'error'; message: string } | { state: 'ready'; email: string } | { state: 'done' };

/**
 * The page behind the emailed "choose a new password" link: only the password and its confirmation, with the same live
 * rule checklist as an invitation. Choosing a password does not sign anyone in: it ends every session, and an account
 * with two-step verification still asks for its code at the next sign-in.
 */
export function ResetPasswordPage(): React.JSX.Element {
  const [stage, setStage] = useState<Stage>({ state: 'loading' });
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect((): void => {
    const found = takeTokenFromAddress();
    if (found === null) {
      setStage({ state: 'invalid' });
    } else {
      setToken(found);
    }
  }, []);

  useEffect((): (() => void) => {
    if (token === null) {
      return (): void => undefined;
    }
    let cancelled = false;
    fetchPasswordResetPreview(token)
      .then((preview): void => {
        if (!cancelled) {
          setStage({ state: 'ready', email: preview.email });
        }
      })
      .catch((err: unknown): void => {
        if (cancelled) {
          return;
        }
        if (err instanceof ApiRequestError && err.status === 404) {
          setStage({ state: 'invalid' });
        } else {
          setStage({ state: 'error', message: submitErrorMessage(err, 'Could not open this link') });
        }
      });
    return (): void => {
      cancelled = true;
    };
  }, [token]);

  const icon = <LockResetOutlinedIcon color="primary" />;

  if (stage.state === 'loading') {
    return (
      <AuthLayout icon={icon} title="Reset your password">
        <Stack spacing={2} role="status" aria-busy="true" aria-label="Opening your link">
          <Skeleton variant="rounded" height={72} />
          <Skeleton variant="rounded" height={56} />
        </Stack>
      </AuthLayout>
    );
  }

  if (stage.state === 'invalid') {
    return (
      <AuthLayout icon={<LinkOffOutlinedIcon color="warning" />} title="This link is not valid">
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          The link may have expired, been used already, or been replaced by a newer one. Ask for a new link and use the newest email.
        </Typography>
        <Stack spacing={1}>
          <Button component={NextLink} href="/forgot-password" variant="contained" fullWidth>
            Send me a new link
          </Button>
          <Button component={NextLink} href="/login" color="inherit" fullWidth>
            Back to sign in
          </Button>
        </Stack>
      </AuthLayout>
    );
  }

  if (stage.state === 'error') {
    return (
      <AuthLayout icon={icon} title="Reset your password">
        <Alert severity="error">{stage.message}</Alert>
      </AuthLayout>
    );
  }

  if (stage.state === 'done') {
    return (
      <AuthLayout icon={<CheckCircleOutlineIcon color="success" />} title="Password changed">
        <Typography color="text.secondary" sx={{ mb: 1 }}>
          Your new password is saved, and you were signed out everywhere.
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          If you use two-step verification, sign-in will still ask for your code.
        </Typography>
        <Button component={NextLink} href="/login" variant="contained" fullWidth>
          Go to sign in
        </Button>
      </AuthLayout>
    );
  }

  const { email } = stage;
  const mismatch = confirm !== '' && confirm !== password;
  const canSubmit = !pending && validatePassword(password, { email }).ok && confirm === password;

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (token === null) {
      setStage({ state: 'invalid' });
      return;
    }
    setPending(true);
    setError(null);
    try {
      await completePasswordReset({ token, password });
      setStage({ state: 'done' });
    } catch (err: unknown) {
      if (err instanceof ApiRequestError && err.status === 404) {
        setStage({ state: 'invalid' });
      } else {
        setError(submitErrorMessage(err, 'Could not change the password'));
        setPending(false);
      }
    }
  };

  return (
    <AuthLayout icon={icon} title="Reset your password" description="Choose a new password for your staff account.">
      <Box sx={{ mb: 3, p: 2, borderRadius: 2, bgcolor: 'action.hover' }}>
        <Typography variant="caption" color="text.secondary">
          Signing in as
        </Typography>
        <Typography sx={{ fontWeight: 600, wordBreak: 'break-all' }}>{email}</Typography>
      </Box>
      {error !== null ? (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      ) : null}
      <Stack component="form" spacing={2} onSubmit={(event): void => void onSubmit(event)} noValidate>
        <NewPasswordField label="Password" value={password} onChange={setPassword} email={email} />
        <PasswordInput
          toggleLabel="Show confirm password"
          label="Confirm password"
          required
          value={confirm}
          onChange={(event): void => setConfirm(event.target.value)}
          autoComplete="new-password"
          error={mismatch}
          helperText={mismatch ? 'The passwords do not match' : undefined}
        />
        <Button type="submit" variant="contained" disabled={!canSubmit}>
          {pending ? 'Saving…' : 'Set new password'}
        </Button>
      </Stack>
    </AuthLayout>
  );
}
