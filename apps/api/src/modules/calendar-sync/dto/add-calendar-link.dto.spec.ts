/**
 * @file apps/api/src/modules/calendar-sync/dto/add-calendar-link.dto.spec.ts
 * @feature calendar-sync
 */

import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AddCalendarLinkDto } from './add-calendar-link.dto';

const GOOD = { label: 'Airbnb', source: 'airbnb', url: 'https://www.airbnb.com/calendar/ical/1.ics?s=abc' };

async function problems(body: Record<string, unknown>): Promise<string[]> {
  const errors = await validate(plainToInstance(AddCalendarLinkDto, body), { whitelist: true, forbidNonWhitelisted: true });
  return errors.map((error) => error.property);
}

describe('AddCalendarLinkDto', () => {
  it('accepts a name, a site and an address, and trims them', async () => {
    expect(await problems(GOOD)).toEqual([]);
    const dto = plainToInstance(AddCalendarLinkDto, { ...GOOD, label: '  Airbnb  ', url: `  ${GOOD.url}  ` });
    expect(dto.label).toBe('Airbnb');
    expect(dto.url).toBe(GOOD.url);
  });

  it.each(['airbnb', 'booking_com', 'other_site'])('accepts the site %s', async (source) => {
    expect(await problems({ ...GOOD, source })).toEqual([]);
  });

  it.each([
    ['website', { source: 'website' }],
    ['phone_email', { source: 'phone_email' }],
    ['no site', { source: undefined }],
    ['a number as the site', { source: 5 }],
    ['an empty name', { label: '' }],
    ['a blank name', { label: '   ' }],
    ['a long name', { label: 'x'.repeat(61) }],
    ['a name that is not text', { label: 42 }],
    ['no address', { url: undefined }],
    ['a short address', { url: 'https://a' }],
    ['a very long address', { url: `https://example.com/${'a'.repeat(2000)}` }],
    ['an address that is not text', { url: { href: 'https://example.com' } }],
  ])('refuses %s', async (_name, change) => {
    expect((await problems({ ...GOOD, ...change })).length).toBeGreaterThan(0);
  });

  it('refuses a field it does not know (no mass assignment of the enabled flag, the stay or the organization)', async () => {
    for (const extra of [{ enabled: false }, { houseId: 'x' }, { organizationId: 'x' }, { urlEncrypted: 'x' }, { lastStatus: 'ok' }]) {
      expect((await problems({ ...GOOD, ...extra })).length).toBeGreaterThan(0);
    }
  });
});
