// @vitest-environment jsdom
/**
 * @file apps/admin/src/features/property/components/property-row-click.test.tsx
 * @feature property
 * @description The Guest extras tab lists open their editor from the row, like Discounts and Stays: no Edit button.
 */

import type { ExtraService, HouseRequestOption } from '@resort-booking/shared-types';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PropertyExtrasForm } from './property-extras-form';
import { PropertyRequestOptionsForm } from './property-request-options-form';

vi.mock('../services/staff-property-api', () => ({
  createPropertyExtra: vi.fn(),
  updatePropertyExtra: vi.fn(),
  deletePropertyExtra: vi.fn(),
  createRequestOption: vi.fn(),
  updateRequestOption: vi.fn(),
  deleteRequestOption: vi.fn(),
}));

const EXTRA: ExtraService = {
  id: 'e1',
  organizationId: 'o',
  propertyId: 'p',
  name: 'Baby mattress',
  description: 'Travel cot',
  kind: 'instant',
  priceCents: 1500,
  currencyCode: 'EUR',
  published: true,
};

const OPTION = { id: 'r1', organizationId: 'o', propertyId: 'p', name: 'Extra pillows', description: 'Hypoallergenic', published: true } as HouseRequestOption;

describe('Guest extras tab: the row opens the editor', () => {
  afterEach(cleanup);

  it('extras: clicking the row opens it, there is no Edit button, and Delete does not open it', async () => {
    render(<PropertyExtrasForm propertyId="p" initial={[EXTRA]} />);
    const row = screen.getByRole('row', { name: /Baby mattress/ });
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();

    await userEvent.click(within(row).getByRole('button', { name: /^Delete/ }));
    expect(screen.queryByRole('dialog', { name: 'Edit extra' })).toBeNull();
    expect(await screen.findByRole('dialog', { name: 'Delete this extra?' })).toBeTruthy();
  });

  it('extras: a click on the row, and Enter on the name, each open the editor filled in', async () => {
    render(<PropertyExtrasForm propertyId="p" initial={[EXTRA]} />);
    await userEvent.click(within(screen.getByRole('row', { name: /Baby mattress/ })).getByText('Priced'));
    const dialog = await screen.findByRole('dialog', { name: 'Edit extra' });
    expect((within(dialog).getByLabelText(/^Name/) as HTMLInputElement).value).toBe('Baby mattress');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    screen.getByRole('button', { name: 'Edit Baby mattress' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('dialog', { name: 'Edit extra' })).toBeTruthy();
  });

  it('requests: the row opens the editor, filled in, and there is no Edit button', async () => {
    render(<PropertyRequestOptionsForm propertyId="p" initial={[OPTION]} />);
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();

    await userEvent.click(within(screen.getByRole('row', { name: /Extra pillows/ })).getByText('Yes'));

    const dialog = await screen.findByRole('dialog', { name: 'Edit request' });
    expect((within(dialog).getByLabelText(/^Name/) as HTMLInputElement).value).toBe('Extra pillows');
  });

  it('requests: Delete does not open the editor', async () => {
    render(<PropertyRequestOptionsForm propertyId="p" initial={[OPTION]} />);

    await userEvent.click(within(screen.getByRole('row', { name: /Extra pillows/ })).getByRole('button', { name: /^Delete/ }));

    expect(screen.queryByRole('dialog', { name: 'Edit request' })).toBeNull();
    expect(await screen.findByRole('dialog', { name: 'Delete this request option?' })).toBeTruthy();
  });
});
