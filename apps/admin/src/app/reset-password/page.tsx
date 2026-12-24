/**
 * @file apps/admin/src/app/reset-password/page.tsx
 * @feature identity
 * @dependencies ResetPasswordPage
 */

import type { Metadata } from 'next';
import { ResetPasswordPage } from '@/features/identity/components/reset-password-page';

export const metadata: Metadata = { title: 'Reset password' };

export const dynamic = 'force-dynamic';

/**
 * Reset link route (public, no sidebar): `/reset-password#token=...`. The token is after the `#`, so this server never sees
 * it; the page reads it in the browser and removes it from the address bar.
 */
export default function ResetPasswordRoute(): React.JSX.Element {
  return <ResetPasswordPage />;
}
