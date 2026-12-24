// @vitest-environment jsdom
/**
 * @file apps/admin/src/test/a11y.test.tsx
 * @shared axe-core checks on admin sign-in, password reset and the report chart (docs/21-accessibility.md)
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RevenueOccupancyCharts } from '@/features/reporting/components/revenue-occupancy-charts';
import { buildChartSeries } from '@/features/reporting/utils/report-chart';
import { ForgotPasswordPage } from '@/features/identity/components/forgot-password-page';
import { StaffLoginPage } from '@/features/identity/components/staff-login-page';
import { a11yViolations } from './axe';

vi.mock('next/navigation', () => ({
  useRouter: (): { replace: () => void; refresh: () => void } => ({ replace: (): void => undefined, refresh: (): void => undefined }),
  useSearchParams: (): { get: () => null } => ({ get: (): null => null }),
}));
vi.mock('@/features/identity/services/staff-identity-api', () => ({
  loginStaff: vi.fn(),
  loginStaffTwoFactor: vi.fn(),
  needsTwoFactor: (): boolean => false,
}));
vi.mock('@/features/identity/services/password-reset-api', () => ({ requestPasswordReset: vi.fn().mockResolvedValue({ requested: true }) }));
vi.mock('@/features/registration', () => ({ RegistrationLink: (): null => null }));

const BUCKETS = buildChartSeries(
  [
    { date: '2027-07-09', revenueCents: 0, occupiedNights: 0, stayCount: 0, pendingCount: 0, cancelledCount: 0 },
    { date: '2027-07-10', revenueCents: 48000, occupiedNights: 1, stayCount: 1, pendingCount: 0, cancelledCount: 0 },
  ],
  2,
);

describe('accessibility (axe)', () => {
  afterEach(cleanup);

  it('the check itself catches broken markup (an input with no label)', async () => {
    const { container } = render(<input />);
    expect((await a11yViolations(container)).join(' ')).toContain('label');
  });

  it('staff sign-in', async () => {
    const { container } = render(<StaffLoginPage />);
    expect(await a11yViolations(container)).toEqual([]);
  });

  it('forgot password: form and the confirmation', async () => {
    const { container } = render(<ForgotPasswordPage />);
    expect(await a11yViolations(container)).toEqual([]);
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'ada@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    await screen.findByRole('heading', { level: 1, name: 'Check your email' });
    expect(await a11yViolations(container)).toEqual([]);
  });

  it('report chart', async () => {
    const { container } = render(<RevenueOccupancyCharts buckets={BUCKETS} currencyCode="EUR" onSelect={(): void => undefined} />);
    expect(await a11yViolations(container)).toEqual([]);
  });
});
