/**
 * @file apps/admin/src/app/configuration/page.tsx
 * @feature configuration
 * @dependencies ConfigurationPage
 */

import type { Metadata } from 'next';
import { ConfigurationPage } from '@/features/configuration';

export const metadata: Metadata = { title: 'Configuration' };

export const dynamic = 'force-dynamic';

/**
 * Configuration route.
 */
export default async function ConfigurationRoute(): Promise<React.JSX.Element> {
  return <ConfigurationPage />;
}
