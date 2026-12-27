/**
 * @file apps/api/src/modules/reservations/dto/save-booking-config.dto.spec.ts
 * @feature reservations
 */

import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SaveBookingConfigDto } from './save-booking-config.dto';

const GOOD = {
  rebookable: false,
  rebookFeeType: 'none',
  rebookFeeValue: 0,
  termsText: '',
  tiers: [{ minDaysBeforeCheckIn: 0, refundPercent: 0 }],
};

async function problems(body: Record<string, unknown>): Promise<string[]> {
  const errors = await validate(plainToInstance(SaveBookingConfigDto, body), { whitelist: true, forbidNonWhitelisted: true });
  return errors.map((error) => error.property);
}

describe('SaveBookingConfigDto: the owner\'s own cancellation terms', () => {
  it('accepts no text at all (the standard wording is used) and ordinary paragraphs', async () => {
    expect(await problems(GOOD)).toEqual([]);
    expect(await problems({ ...GOOD, termsText: 'Days count before check-in.\n\nWe refund in full if we cancel.' })).toEqual([]);
    expect(await problems({ ...GOOD, termsText: 'Café, naïve, 日本語, €50 — “quotes” and emoji 🏖️ are fine.' })).toEqual([]);
  });

  it('requires the field to be sent as text', async () => {
    expect(await problems({ ...GOOD, termsText: undefined })).toEqual(['termsText']);
    expect(await problems({ ...GOOD, termsText: 5 })).toEqual(['termsText']);
    expect(await problems({ ...GOOD, termsText: ['a'] })).toEqual(['termsText']);
    expect(await problems({ ...GOOD, termsText: null })).toEqual(['termsText']);
  });

  it('allows exactly 1500 characters and refuses one more', async () => {
    expect(await problems({ ...GOOD, termsText: 'a'.repeat(1500) })).toEqual([]);
    expect(await problems({ ...GOOD, termsText: 'a'.repeat(1501) })).toEqual(['termsText']);
  });

  it('measures the length after trimming and tidying line ends, so what is stored is what was counted', () => {
    const dto = plainToInstance(SaveBookingConfigDto, { ...GOOD, termsText: '  first\r\nsecond\rthird  ' });

    expect(dto.termsText).toBe('first\nsecond\nthird');
  });

  it.each([
    ['a null character', 'a\u0000b'],
    ['an escape character', 'a\u001Bb'],
    ['a bell', 'a\u0007b'],
    ['a delete character', 'a\u007Fb'],
    ['a vertical tab', 'a\u000Bb'],
  ])('refuses %s', async (_name, termsText) => {
    expect(await problems({ ...GOOD, termsText })).toEqual(['termsText']);
  });

  it('keeps markup as plain text: it is stored as written and the guest page shows it as text, never as HTML', () => {
    const dto = plainToInstance(SaveBookingConfigDto, { ...GOOD, termsText: '<script>alert(1)</script> <b>bold</b>' });

    expect(dto.termsText).toBe('<script>alert(1)</script> <b>bold</b>');
  });

  it('still refuses an unknown extra field next to it', async () => {
    expect(await problems({ ...GOOD, organizationId: 'x' })).toEqual(['organizationId']);
  });
});
