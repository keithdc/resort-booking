/**
 * @file apps/admin/src/features/identity/services/password-reset-api.ts
 * @feature identity
 * @dependencies public-api
 * The public "forgot your password" routes: ask for a link, open it, choose the new password. The token always travels in
 * the request BODY, never in a URL.
 */

import type { PasswordResetComplete, PasswordResetDone, PasswordResetPreview, PasswordResetRequested } from '@resort-booking/shared-types';
import { requestPublicApiOk } from '@/shared/services/public-api';

/** POST /staff/password-reset/request: the same answer for every address. */
export function requestPasswordReset(email: string): Promise<PasswordResetRequested> {
  return requestPublicApiOk<PasswordResetRequested>('/staff/password-reset/request', 'POST', { email });
}

/** POST /staff/password-reset/preview: the sign-in email for an open link (404 for any link that no longer works). */
export function fetchPasswordResetPreview(token: string): Promise<PasswordResetPreview> {
  return requestPublicApiOk<PasswordResetPreview>('/staff/password-reset/preview', 'POST', { token });
}

/** POST /staff/password-reset/complete: chooses the new password. Nobody is signed in by it. */
export function completePasswordReset(body: PasswordResetComplete): Promise<PasswordResetDone> {
  return requestPublicApiOk<PasswordResetDone>('/staff/password-reset/complete', 'POST', body);
}
