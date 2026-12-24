/**
 * @file apps/admin/src/app/login/page.tsx
 * @feature identity
 * @dependencies StaffLoginPage
 */

import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StaffLoginPage } from '@/features/identity/components/staff-login-page';

export const metadata: Metadata = { title: 'Sign in' };

export const dynamic = 'force-dynamic';

/**
 * Staff login route (no sidebar).
 */
export default function LoginRoute(): React.JSX.Element {
  return (
    <Suspense>
      <StaffLoginPage />
    </Suspense>
  );
}
