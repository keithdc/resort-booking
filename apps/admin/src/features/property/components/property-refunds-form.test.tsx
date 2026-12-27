// @vitest-environment jsdom
/**
 * @file apps/admin/src/features/property/components/property-refunds-form.test.tsx
 * @feature property
 * The refund ladder editor: a NEW property shows its single catch-all row (0 days, 0%) with a hint, and saving still works.
 */

import type { PropertyBookingConfig } from '@resort-booking/shared-types';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PropertyRefundsForm } from './property-refunds-form';

const api = vi.hoisted(() => ({
  savePropertyBookingConfig: vi.fn<(propertyId: string, body: unknown) => Promise<{ config: PropertyBookingConfig; invertedWarning: boolean }>>(),
}));

vi.mock('../services/staff-property-api', () => api);

const NEW_PROPERTY: PropertyBookingConfig = {
  propertyId: 'p1',
  propertyName: 'Lake House',
  rebookable: false,
  rebookFeeType: 'none',
  rebookFeeValue: 0,
  termsText: '',
  tiers: [{ id: 't1', propertyId: 'p1', minDaysBeforeCheckIn: 0, refundPercent: 0 }],
};

describe('PropertyRefundsForm', () => {
  beforeEach(() => {
    api.savePropertyBookingConfig.mockReset();
  });
  afterEach(cleanup);

  it('shows the one starting row of a new property (0 days before check-in, 0%) and explains it', () => {
    render(<PropertyRefundsForm propertyId="p1" initial={NEW_PROPERTY} />);

    expect(screen.getAllByLabelText('Days before check-in')).toHaveLength(1);
    expect((screen.getByLabelText('Days before check-in') as HTMLInputElement).value).toBe('0');
    expect((screen.getByLabelText('Refund %') as HTMLInputElement).value).toBe('0');
    expect(screen.getByText(/starts with no refund when a guest cancels/)).toBeTruthy();
  });

  it('says changing dates is not ready, and cannot be switched on; a property already on can switch it off', () => {
    const { unmount } = render(<PropertyRefundsForm propertyId="p1" initial={NEW_PROPERTY} />);
    expect(screen.getByText(/Changing dates is not ready yet/)).toBeTruthy();
    const off = screen.getByRole('switch', { name: /Guests can rebook dates/ });
    expect((off as HTMLInputElement).disabled).toBe(true);
    unmount();
    render(<PropertyRefundsForm propertyId="p1" initial={{ ...NEW_PROPERTY, rebookable: true }} />);
    const on = screen.getByRole('switch', { name: /Guests can rebook dates/ });
    expect((on as HTMLInputElement).disabled).toBe(false);
  });

  it('discards unsaved edits back to the saved rules, and is off when nothing changed', () => {
    render(<PropertyRefundsForm propertyId="p1" initial={{ ...NEW_PROPERTY, termsText: 'Saved text' }} />);
    const discard = screen.getByRole('button', { name: 'Discard changes' });
    expect((discard as HTMLButtonElement).disabled).toBe(true);
    const box = screen.getByLabelText(/Your own cancellation terms/);
    fireEvent.change(box, { target: { value: 'Something else' } });
    expect((discard as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(discard);
    expect((box as HTMLTextAreaElement).value).toBe('Saved text');
    expect((discard as HTMLButtonElement).disabled).toBe(true);
  });

  it('does not show the hint for a ladder the owner has set up', () => {
    render(
      <PropertyRefundsForm
        propertyId="p1"
        initial={{
          ...NEW_PROPERTY,
          tiers: [
            { id: 't1', propertyId: 'p1', minDaysBeforeCheckIn: 7, refundPercent: 100 },
            { id: 't2', propertyId: 'p1', minDaysBeforeCheckIn: 0, refundPercent: 0 },
          ],
        }}
      />,
    );

    expect(screen.queryByText(/starts with no refund when a guest cancels/)).toBeNull();
  });

  it('saves the single row without the inverted-ladder warning', async () => {
    api.savePropertyBookingConfig.mockResolvedValue({ config: NEW_PROPERTY, invertedWarning: false });
    render(<PropertyRefundsForm propertyId="p1" initial={NEW_PROPERTY} />);

    fireEvent.click(screen.getByRole('button', { name: 'Save cancellation rules' }));

    await waitFor(() =>
      expect(api.savePropertyBookingConfig).toHaveBeenCalledWith('p1', expect.objectContaining({ tiers: [{ minDaysBeforeCheckIn: 0, refundPercent: 0 }] })),
    );
    expect(await screen.findByText('Refunds saved')).toBeTruthy();
    expect(screen.queryByText(/farther-out tier refunds less/)).toBeNull();
  });

  describe('the owner\'s own cancellation terms', () => {
    const TERMS = 'Our own rules.\n\nWe refund in full if we cancel. The 14-day withdrawal right does not apply.';

    it('shows the saved text, a character count, and what the standard wording is', () => {
      render(<PropertyRefundsForm propertyId="p1" initial={{ ...NEW_PROPERTY, termsText: TERMS }} />);

      expect((screen.getByLabelText('Your own cancellation terms (optional)') as HTMLTextAreaElement).value).toBe(TERMS);
      expect(screen.getByText(`${String(TERMS.length)} / 1500 characters`)).toBeTruthy();
      const standard = screen.getByRole('group', { name: 'The standard wording' });
      expect(standard.textContent).toContain('no 14-day right of withdrawal');
    });

    it('starts empty, which means the standard wording, and stops typing at 1500 characters', () => {
      render(<PropertyRefundsForm propertyId="p1" initial={NEW_PROPERTY} />);

      const box = screen.getByLabelText('Your own cancellation terms (optional)') as HTMLTextAreaElement;
      expect(box.value).toBe('');
      expect(box.getAttribute('maxlength')).toBe('1500');
    });

    it('sends the text with the rest when saving, and shows what the API stored', async () => {
      api.savePropertyBookingConfig.mockResolvedValue({ config: { ...NEW_PROPERTY, termsText: 'Stored text. Withdrawal right: none.' }, invertedWarning: false });
      render(<PropertyRefundsForm propertyId="p1" initial={NEW_PROPERTY} />);

      fireEvent.change(screen.getByLabelText('Your own cancellation terms (optional)'), { target: { value: '  Stored text. Withdrawal right: none.  ' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save cancellation rules' }));

      await waitFor(() =>
        expect(api.savePropertyBookingConfig).toHaveBeenCalledWith('p1', expect.objectContaining({ termsText: '  Stored text. Withdrawal right: none.  ' })),
      );
      await waitFor(() =>
        expect((screen.getByLabelText('Your own cancellation terms (optional)') as HTMLTextAreaElement).value).toBe('Stored text. Withdrawal right: none.'),
      );
    });

    it('warns when the own wording leaves out the 14-day withdrawal right, and not when it mentions it or is empty', () => {
      render(<PropertyRefundsForm propertyId="p1" initial={NEW_PROPERTY} />);
      const box = screen.getByLabelText('Your own cancellation terms (optional)');
      expect(screen.queryByText(/does not mention the 14-day withdrawal right/)).toBeNull();

      fireEvent.change(box, { target: { value: 'Refunds follow the steps above.' } });
      expect(screen.getByText(/does not mention the 14-day withdrawal right/)).toBeTruthy();

      fireEvent.change(box, { target: { value: 'No right of withdrawal applies to these dates.' } });
      expect(screen.queryByText(/does not mention the 14-day withdrawal right/)).toBeNull();
    });

    it('copies the standard wording into the box as a starting point', () => {
      render(<PropertyRefundsForm propertyId="p1" initial={NEW_PROPERTY} />);

      fireEvent.click(screen.getByRole('button', { name: 'Copy the standard wording into the box' }));

      const value = (screen.getByLabelText('Your own cancellation terms (optional)') as HTMLTextAreaElement).value;
      expect(value).toContain('Days are counted before check-in at 00:00');
      expect(value).toContain('You have no 14-day right of withdrawal');
    });
  });
});
