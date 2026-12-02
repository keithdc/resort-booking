// @vitest-environment jsdom
/**
 * @file apps/web/src/features/houses/components/extra-services-highlight.test.tsx
 * @feature houses
 */

import type { ExtraService } from '@resort-booking/shared-types';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ExtraServicesHighlight } from './extra-services-highlight';

function extra(id: string, overrides: Partial<ExtraService> = {}): ExtraService {
  return {
    id,
    organizationId: 'o',
    propertyId: 'p',
    name: `Extra ${id}`,
    description: '',
    kind: 'instant',
    priceCents: 4500,
    currencyCode: 'EUR',
    published: true,
    ...overrides,
  };
}

describe('ExtraServicesHighlight', () => {
  afterEach(cleanup);

  it('shows nothing when the property has no extras', () => {
    const { container } = render(<ExtraServicesHighlight extras={[]} />);

    expect(container.textContent).toBe('');
  });

  it('lists every extra under its own heading, a priced one with its price and an ask-us one as such', () => {
    render(
      <ExtraServicesHighlight
        extras={[extra('a', { name: 'Late checkout' }), extra('b', { name: 'Private dinner', kind: 'on_request', priceCents: 0 })]}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Extra services' })).toBeTruthy();
    const items = within(screen.getByRole('list', { name: 'Extra services' })).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect((items[0]?.textContent ?? '').replace(/\s/g, ' ')).toContain('Late checkout');
    expect((items[0]?.textContent ?? '').replace(/\s/g, ' ')).toContain('45,00 €');
    expect(items[1]?.textContent).toContain('Private dinner');
    expect(items[1]?.textContent).toContain('Ask us if available');
    expect(items[1]?.textContent).not.toContain('€');
  });

  it('shows the short description under the name when there is one', () => {
    render(<ExtraServicesHighlight extras={[extra('a', { name: 'Extra mattress', description: 'Fold-out mattress for one extra sleeper' })]} />);

    expect(screen.getByText('Fold-out mattress for one extra sleeper')).toBeTruthy();
  });
});
