// @vitest-environment jsdom
/**
 * @file apps/web/src/shared/components/cancellation-policy.test.tsx
 * @shared CancellationPolicySection
 */

import type { CancellationPolicy } from '@resort-booking/shared-types';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CancellationPolicySection } from './cancellation-policy';

function policy(overrides: Partial<CancellationPolicy> = {}): CancellationPolicy {
  return {
    propertyId: 'p',
    tiers: [
      { minDaysBeforeCheckIn: 7, refundPercent: 100 },
      { minDaysBeforeCheckIn: 3, refundPercent: 75 },
      { minDaysBeforeCheckIn: 0, refundPercent: 0 },
    ],
    rebookable: false,
    rebookFeeType: 'none',
    rebookFeeValue: 0,
    termsText: '',
    ...overrides,
  };
}

function section(): HTMLElement {
  return screen.getByLabelText('Cancellation and changes');
}

describe('CancellationPolicySection', () => {
  afterEach((): void => {
    cleanup();
    window.location.hash = '';
  });

  it('can be linked to from the checkout tick-box, with room above it under the sticky header', () => {
    render(<CancellationPolicySection policy={policy()} currencyCode="EUR" />);

    expect(section().id).toBe('cancellation-policy');
  });

  it('keeps the same anchor even when the policy could not be loaded', () => {
    render(<CancellationPolicySection policy={null} currencyCode="EUR" />);

    expect(section().id).toBe('cancellation-policy');
  });

  it('leads with a one-line summary', () => {
    render(<CancellationPolicySection policy={policy()} currencyCode="EUR" />);

    expect(screen.getByText('Full refund until 7 days before check-in')).toBeTruthy();
  });

  it('lists the refund steps as an ordered list with text and percent, earliest first', () => {
    render(<CancellationPolicySection policy={policy()} currencyCode="EUR" />);

    const list = screen.getByRole('list', { name: 'Refund by cancellation date' });
    expect(list.tagName).toBe('OL');
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '7 or more days beforeFull refund',
      '3 to 6 days before75% refund',
      'Less than 3 days, or no-showNo refund',
    ]);
  });

  it('colours the steps by refund so full, partial and none differ', () => {
    render(<CancellationPolicySection policy={policy()} currencyCode="EUR" />);

    const items = within(screen.getByRole('list', { name: 'Refund by cancellation date' })).getAllByRole('listitem');
    expect(items.map((item) => item.getAttribute('data-tone'))).toEqual(['success', 'warning', 'error']);
  });

  it('turns the steps into deadlines when the check-in is known', () => {
    render(<CancellationPolicySection policy={policy()} currencyCode="EUR" checkIn="2026-12-10" />);

    expect(screen.getByText('Full refund until 3 Dec 2026')).toBeTruthy();
    expect(screen.getByText('3 Dec 2026 to 7 Dec 2026')).toBeTruthy();
    expect(screen.getByText('Deadlines are at 00:00, property local time.')).toBeTruthy();
  });

  it('shows no deadlines without a check-in', () => {
    render(<CancellationPolicySection policy={policy()} currencyCode="EUR" />);

    expect(screen.queryByText(/Deadlines are at/)).toBeNull();
  });

  it('keeps the full terms in a collapsed fold that is still in the page', () => {
    render(<CancellationPolicySection policy={policy()} currencyCode="EUR" />);

    const toggle = screen.getByRole('button', { name: 'Full cancellation terms' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(section().textContent).toContain('If the property has to cancel, you get 100% of what you paid back.');
  });

  it('opens the fold when the guest clicks it', () => {
    render(<CancellationPolicySection policy={policy()} currencyCode="EUR" />);
    const toggle = screen.getByRole('button', { name: 'Full cancellation terms' });

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('opens the fold when the page is opened on the cancellation-terms link', () => {
    window.location.hash = '#cancellation-policy';
    render(<CancellationPolicySection policy={policy()} currencyCode="EUR" />);

    expect(screen.getByRole('button', { name: 'Full cancellation terms' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('opens the fold when the checkout link is clicked on the same page', () => {
    render(<CancellationPolicySection policy={policy()} currencyCode="EUR" />);

    act(() => {
      window.location.hash = '#cancellation-policy';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });

    expect(screen.getByRole('button', { name: 'Full cancellation terms' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('shows the fee for changing dates', () => {
    render(<CancellationPolicySection policy={policy({ rebookable: true, rebookFeeType: 'fixed', rebookFeeValue: 25 })} currencyCode="EUR" />);

    expect((section().textContent ?? '').replace(/\s/g, ' ')).toContain('fee of 25,00 €');
  });

  it('shows the summary "No refund when cancelling" when nothing is refunded (also the default of a new property)', () => {
    render(<CancellationPolicySection policy={policy({ tiers: [{ minDaysBeforeCheckIn: 0, refundPercent: 0 }] })} currencyCode="EUR" />);

    expect(screen.getByText('No refund when cancelling')).toBeTruthy();
    expect(section().textContent).toContain('Any time before check-in');
  });

  it('states the property-cancels refund and the missing 14-day withdrawal right in the standard wording', () => {
    render(<CancellationPolicySection policy={policy()} currencyCode="EUR" />);

    expect(section().textContent).toContain('If the property has to cancel, you get 100% of what you paid back.');
    expect(section().textContent).toContain('You have no 14-day right of withdrawal because this is a booking for specific dates.');
  });

  it('explains how days are counted', () => {
    render(<CancellationPolicySection policy={policy()} currencyCode="EUR" />);

    expect(section().textContent).toContain('counted before check-in at 00:00');
  });

  it('shows the owner\'s own terms in place of the three standard sentences, after the date-change rule', () => {
    render(<CancellationPolicySection policy={policy({ termsText: 'Our own rules.\n\nSecond paragraph.\nSame paragraph, next line.' })} currencyCode="EUR" />);

    const text = section().textContent ?? '';
    expect(text).toContain('Dates cannot be changed after booking.');
    expect(text).toContain('Our own rules.');
    expect(text).toContain('Second paragraph.');
    expect(text).not.toContain('counted before check-in at 00:00, property local time');
    expect(text).not.toContain('If the property has to cancel, you get 100%');
    expect(text).not.toContain('14-day right of withdrawal');
    const paragraphs = within(section()).getAllByText(/Our own rules\.|Second paragraph\./);
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[1]?.textContent).toBe('Second paragraph.\nSame paragraph, next line.');
    expect(getComputedStyle(paragraphs[1] as HTMLElement).whiteSpace).toBe('pre-line');
  });

  it('shows the owner\'s text as plain text, never as markup', () => {
    render(<CancellationPolicySection policy={policy({ termsText: '<img src=x onerror=alert(1)> <b>bold</b> <a href="javascript:alert(1)">link</a>' })} currencyCode="EUR" />);

    expect(section().querySelector('img')).toBeNull();
    expect(section().querySelector('b')).toBeNull();
    expect(section().querySelector('a')).toBeNull();
    expect(section().textContent).toContain('<img src=x onerror=alert(1)> <b>bold</b>');
  });

  it('falls back to the standard wording for a blank text', () => {
    render(<CancellationPolicySection policy={policy({ termsText: '   \n\n  ' })} currencyCode="EUR" />);

    expect(section().textContent).toContain('14-day right of withdrawal');
  });

  it('does not invent a ladder when the property has none', () => {
    render(<CancellationPolicySection policy={policy({ tiers: [] })} currencyCode="EUR" />);

    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByText(/refund until/i)).toBeNull();
    expect(section().textContent).toContain('have not been published yet');
  });

  it('tells guests to ask the property when the policy could not be loaded', () => {
    render(<CancellationPolicySection policy={null} currencyCode="EUR" />);

    expect(section().textContent).toContain('could not be loaded');
    expect(section().textContent).toContain('contact the property');
  });
});
