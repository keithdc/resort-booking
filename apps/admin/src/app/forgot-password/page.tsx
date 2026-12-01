/**
 * @file apps/admin/src/app/forgot-password/page.tsx
 * @feature identity
 * @dependencies ForgotPasswordPage
 */

import { ForgotPasswordPage } from '@/features/identity/components/forgot-password-page';

export const dynamic = 'force-dynamic';

/** "Forgot your password?" route (public, no sidebar). */
export default function ForgotPasswordRoute(): React.JSX.Element {
  return <ForgotPasswordPage />;
}
