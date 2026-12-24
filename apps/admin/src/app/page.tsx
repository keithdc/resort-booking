/**
 * @file apps/admin/src/app/page.tsx
 * @feature reservations
 * @dependencies OccupancyHomePage
 */

import type { Metadata } from 'next';
import { OccupancyHomePage } from '@/features/reservations';

export const metadata: Metadata = { title: 'Calendar' };

export const dynamic = 'force-dynamic';

/**
 * Admin home calendar.
 */
export default async function Home(): Promise<React.JSX.Element> {
  return <OccupancyHomePage />;
}
