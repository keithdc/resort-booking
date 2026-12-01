/**
 * @file apps/api/src/modules/calendar-sync/calendar-secret.spec.ts
 * @feature calendar-sync
 */

import { ConfigService } from '@nestjs/config';
import { CalendarSecret, UnreadableCalendarLinkError } from './calendar-secret';

const KEY = 'ab'.repeat(32);
const OTHER_KEY = 'cd'.repeat(32);
const HOUSE = '33333333-3333-4333-8333-333333333331';
const OTHER_HOUSE = '33333333-3333-4333-8333-333333333332';
const URL_TEXT = 'https://www.airbnb.com/calendar/ical/123.ics?s=top-secret-token';

const secret = (env: Record<string, string> = { CALENDAR_SECRET_KEY: KEY }): CalendarSecret => new CalendarSecret(new ConfigService(env));

describe('CalendarSecret: the key', () => {
  const original = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = original;
  });

  it('uses a development key (with a warning) outside production when none is set', () => {
    process.env.NODE_ENV = 'development';
    const dev = new CalendarSecret(new ConfigService({}));
    expect(dev.decryptLink(dev.encryptLink(URL_TEXT, HOUSE), HOUSE)).toBe(URL_TEXT);
  });

  it('refuses to start in production without a key, or with a malformed one', () => {
    process.env.NODE_ENV = 'production';
    expect(() => new CalendarSecret(new ConfigService({}))).toThrow('CALENDAR_SECRET_KEY is not set');
    expect(() => new CalendarSecret(new ConfigService({ CALENDAR_SECRET_KEY: 'too-short' }))).toThrow('must be 32 random bytes');
    expect(() => new CalendarSecret(new ConfigService({ CALENDAR_SECRET_KEY: KEY, CALENDAR_SECRET_KEY_PREVIOUS: 'nope' }))).toThrow('PREVIOUS');
  });

  it('accepts base64 and never prints the key in an error', () => {
    expect(() => secret({ CALENDAR_SECRET_KEY: Buffer.alloc(32, 7).toString('base64') })).not.toThrow();
    try {
      secret({ CALENDAR_SECRET_KEY: 'definitely-not-a-key' });
    } catch (error: unknown) {
      expect(String(error)).not.toContain('definitely-not-a-key');
    }
  });
});

describe('CalendarSecret: import links at rest', () => {
  it('round-trips an address and never stores it as text', () => {
    const s = secret();
    const stored = s.encryptLink(URL_TEXT, HOUSE);
    expect(stored).toMatch(/^v1:[\w-]+:[\w-]+:[\w-]+$/);
    expect(stored).not.toContain('airbnb');
    expect(stored).not.toContain('top-secret');
    expect(s.decryptLink(stored, HOUSE)).toBe(URL_TEXT);
  });

  it('makes a different ciphertext each time', () => {
    const s = secret();
    expect(s.encryptLink(URL_TEXT, HOUSE)).not.toBe(s.encryptLink(URL_TEXT, HOUSE));
  });

  it('refuses a row copied onto another stay, a changed row, and another key', () => {
    const s = secret();
    const stored = s.encryptLink(URL_TEXT, HOUSE);
    expect(() => s.decryptLink(stored, OTHER_HOUSE)).toThrow(UnreadableCalendarLinkError);
    const parts = stored.split(':');
    parts[3] = `${parts[3] ?? ''}AA`;
    expect(() => s.decryptLink(parts.join(':'), HOUSE)).toThrow(UnreadableCalendarLinkError);
    expect(() => secret({ CALENDAR_SECRET_KEY: OTHER_KEY }).decryptLink(stored, HOUSE)).toThrow(UnreadableCalendarLinkError);
    expect(() => s.decryptLink('not a stored link', HOUSE)).toThrow(UnreadableCalendarLinkError);
    expect(() => s.decryptLink('v9:a:b:c', HOUSE)).toThrow(UnreadableCalendarLinkError);
  });

  it('rotates: the previous key still reads, and reencrypt moves a link to the new key', () => {
    const old = secret({ CALENDAR_SECRET_KEY: KEY });
    const stored = old.encryptLink(URL_TEXT, HOUSE);
    const rotated = secret({ CALENDAR_SECRET_KEY: OTHER_KEY, CALENDAR_SECRET_KEY_PREVIOUS: KEY });
    expect(rotated.decryptLink(stored, HOUSE)).toBe(URL_TEXT);
    const fresh = rotated.reencryptLink(stored, HOUSE);
    expect(fresh).not.toBeNull();
    expect(rotated.reencryptLink(fresh ?? '', HOUSE)).toBeNull();
    expect(secret({ CALENDAR_SECRET_KEY: OTHER_KEY }).decryptLink(fresh ?? '', HOUSE)).toBe(URL_TEXT);
    expect(rotated.reencryptLink('garbage', HOUSE)).toBeNull();
  });

  it('gives the same hash for the same link and stay, a different one otherwise, and never the address', () => {
    const s = secret();
    expect(s.linkHash(URL_TEXT, HOUSE)).toBe(s.linkHash(URL_TEXT, HOUSE));
    expect(s.linkHash(URL_TEXT, HOUSE)).not.toBe(s.linkHash(URL_TEXT, OTHER_HOUSE));
    expect(s.linkHash(URL_TEXT, HOUSE)).not.toBe(s.linkHash(`${URL_TEXT}x`, HOUSE));
    expect(s.linkHash(URL_TEXT, HOUSE)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('CalendarSecret: the export address', () => {
  it('is stable for a stay and version, different for another stay or version or key', () => {
    const s = secret();
    expect(s.feedToken(HOUSE, 1)).toBe(s.feedToken(HOUSE, 1));
    expect(s.feedToken(HOUSE, 1)).not.toBe(s.feedToken(HOUSE, 2));
    expect(s.feedToken(HOUSE, 1)).not.toBe(s.feedToken(OTHER_HOUSE, 1));
    expect(secret({ CALENDAR_SECRET_KEY: OTHER_KEY }).feedToken(HOUSE, 1)).not.toBe(s.feedToken(HOUSE, 1));
    expect(s.feedToken(HOUSE, 1)).toMatch(new RegExp(`^${HOUSE}\\.[A-Za-z0-9_-]{43}$`));
  });

  it('names the stay and checks the signature against the stay\'s current version', () => {
    const s = secret();
    const token = s.feedToken(HOUSE, 3);
    expect(s.houseIdOf(token)).toBe(HOUSE);
    expect(s.isValidFeedToken(token, HOUSE, 3)).toBe(true);
    expect(s.isValidFeedToken(token, HOUSE, 4)).toBe(false);
    expect(s.isValidFeedToken(token, OTHER_HOUSE, 3)).toBe(false);
    expect(s.isValidFeedToken(`${HOUSE}.${'A'.repeat(43)}`, HOUSE, 3)).toBe(false);
  });

  it.each([
    ['empty', ''],
    ['no signature', HOUSE],
    ['not a uuid', `not-a-uuid.${'A'.repeat(43)}`],
    ['short signature', `${HOUSE}.abc`],
    ['long signature', `${HOUSE}.${'A'.repeat(60)}`],
    ['extra part', `${HOUSE}.${'A'.repeat(43)}.more`],
    ['bad characters', `${HOUSE}.${'*'.repeat(43)}`],
    ['sql', `${HOUSE}'; DROP TABLE houses;--.${'A'.repeat(43)}`],
  ])('refuses a malformed address: %s', (_name, token) => {
    expect(secret().houseIdOf(token)).toBeNull();
  });

  it('makes entry ids that cannot be matched to booking ids', () => {
    const s = secret();
    const id = s.feedEntryId(HOUSE, 'booking-1');
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(id).toBe(s.feedEntryId(HOUSE, 'booking-1'));
    expect(id).not.toBe(s.feedEntryId(HOUSE, 'booking-2'));
    expect(id).not.toBe(s.feedEntryId(OTHER_HOUSE, 'booking-1'));
    expect(id).not.toContain('booking');
  });
});
