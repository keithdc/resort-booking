/**
 * @file apps/api/src/modules/calendar-sync/safe-fetch.spec.ts
 * @feature calendar-sync
 * The network is faked: nothing here touches the internet or a name server.
 */

import { EventEmitter } from 'node:events';
import {
  CalendarFetchError,
  DEFAULT_FETCH_LIMITS,
  fetchCalendarText,
  httpsTransport,
  isPublicAddress,
  validateCalendarUrl,
  type CalendarTransport,
  type FetchDependencies,
  type ResolvedAddress,
  type TransportResponse,
} from './safe-fetch';

const SECRET = 's=top-secret-token-123';
const GOOD_URL = `https://www.airbnb.com/calendar/ical/123.ics?${SECRET}`;
const PUBLIC: ResolvedAddress = { address: '93.184.216.34', family: 4 };

const calendar = (body = 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n'): TransportResponse => ({ status: 200, headers: { 'content-type': 'text/calendar; charset=utf-8' }, body: Buffer.from(body) });

function deps(overrides: Partial<FetchDependencies> & { responses?: TransportResponse[] } = {}): FetchDependencies & { get: jest.Mock; resolve: jest.Mock } {
  const queue = [...(overrides.responses ?? [calendar()])];
  const get = jest.fn(async (): Promise<TransportResponse> => queue.shift() ?? calendar());
  const resolve = jest.fn(async (): Promise<ResolvedAddress[]> => [PUBLIC]);
  const transport: CalendarTransport = { get };
  return { resolve: overrides.resolve ?? resolve, transport, ...(overrides.allowedHosts === undefined ? {} : { allowedHosts: overrides.allowedHosts }), get } as FetchDependencies & { get: jest.Mock; resolve: jest.Mock };
}

async function failure(promise: Promise<unknown>): Promise<CalendarFetchError> {
  try {
    await promise;
  } catch (error: unknown) {
    if (error instanceof CalendarFetchError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected a CalendarFetchError');
}

describe('isPublicAddress', () => {
  it.each(['8.8.8.8', '93.184.216.34', '1.1.1.1', '2606:4700:4700::1111', '2a00:1450:4007:80f::200e'])('accepts the public address %s', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });

  it.each([
    ['loopback', '127.0.0.1'],
    ['loopback range', '127.8.8.8'],
    ['private 10', '10.1.2.3'],
    ['private 172', '172.16.0.1'],
    ['private 172 top', '172.31.255.255'],
    ['private 192.168', '192.168.1.1'],
    ['link-local and cloud metadata', '169.254.169.254'],
    ['this network', '0.0.0.0'],
    ['carrier-grade NAT', '100.64.0.1'],
    ['multicast', '224.0.0.1'],
    ['reserved', '240.0.0.1'],
    ['broadcast', '255.255.255.255'],
    ['documentation', '203.0.113.9'],
    ['IPv6 loopback', '::1'],
    ['IPv6 unspecified', '::'],
    ['IPv6 unique local', 'fd12:3456:789a::1'],
    ['IPv6 link-local', 'fe80::1'],
    ['IPv6 multicast', 'ff02::1'],
    ['IPv6 documentation', '2001:db8::1'],
    ['IPv4-mapped loopback', '::ffff:127.0.0.1'],
    ['IPv4-mapped loopback in hex', '::ffff:7f00:1'],
    ['IPv4-mapped metadata', '::ffff:169.254.169.254'],
    ['IPv4-mapped private', '::ffff:10.0.0.1'],
    ['NAT64 of loopback', '64:ff9b::7f00:1'],
    ['NAT64 of private', '64:ff9b::a00:1'],
    ['6to4 of loopback', '2002:7f00:1::1'],
    ['6to4 of private', '2002:c0a8:101::1'],
    ['IPv4-compatible', '::7f00:1'],
    ['not an address', 'not-an-ip'],
    ['empty', ''],
  ])('refuses %s (%s)', (_name, address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it('accepts an IPv4-mapped PUBLIC address', () => {
    expect(isPublicAddress('::ffff:8.8.8.8')).toBe(true);
  });
});

describe('validateCalendarUrl', () => {
  it('accepts a plain https address and keeps it whole', () => {
    expect(validateCalendarUrl(` ${GOOD_URL} `).toString()).toBe(GOOD_URL);
  });

  it.each([
    ['http', 'http://www.airbnb.com/calendar.ics'],
    ['ftp', 'ftp://www.airbnb.com/calendar.ics'],
    ['a file', 'file:///etc/passwd'],
    ['javascript', 'javascript:alert(1)'],
    ['a user name', 'https://user:pass@www.airbnb.com/calendar.ics'],
    ['a user name only', 'https://user@www.airbnb.com/calendar.ics'],
    ['another port', 'https://www.airbnb.com:8443/calendar.ics'],
    ['an IPv4 number', 'https://93.184.216.34/calendar.ics'],
    ['an IPv4 number written as one integer', 'https://2130706433/calendar.ics'],
    ['an IPv4 number in hex', 'https://0x7f.0.0.1/calendar.ics'],
    ['an IPv6 number', 'https://[::1]/calendar.ics'],
    ['localhost', 'https://localhost/calendar.ics'],
    ['a name without a dot', 'https://intranet/calendar.ics'],
    ['a .local name', 'https://printer.local/calendar.ics'],
    ['a .internal name', 'https://metadata.google.internal/calendar.ics'],
    ['nothing', ''],
    ['spaces', '   '],
    ['not an address', 'hello there'],
  ])('refuses %s', (_name, value) => {
    expect(() => validateCalendarUrl(value)).toThrow(CalendarFetchError);
  });

  it('refuses a very long address', () => {
    expect(() => validateCalendarUrl(`https://www.airbnb.com/${'a'.repeat(2100)}`)).toThrow(CalendarFetchError);
  });

  it('only allows the listed hosts and their subdomains when a list is set', () => {
    const allowed = ['airbnb.com', 'ical.booking.com'];
    expect(() => validateCalendarUrl('https://www.airbnb.com/c.ics', allowed)).not.toThrow();
    expect(() => validateCalendarUrl('https://airbnb.com/c.ics', allowed)).not.toThrow();
    expect(() => validateCalendarUrl('https://ical.booking.com/c.ics', allowed)).not.toThrow();
    expect(() => validateCalendarUrl('https://evilairbnb.com/c.ics', allowed)).toThrow(CalendarFetchError);
    expect(() => validateCalendarUrl('https://airbnb.com.evil.example/c.ics', allowed)).toThrow(CalendarFetchError);
    expect(() => validateCalendarUrl('https://example.org/c.ics', allowed)).toThrow(CalendarFetchError);
  });
});

describe('fetchCalendarText', () => {
  it('returns the calendar text and connects to the address it checked', async () => {
    const d = deps({ responses: [calendar('BEGIN:VCALENDAR\r\nX:1\r\nEND:VCALENDAR')] });
    await expect(fetchCalendarText(GOOD_URL, d)).resolves.toContain('X:1');
    expect(d.resolve).toHaveBeenCalledWith('www.airbnb.com');
    expect(d.get).toHaveBeenCalledWith(expect.anything(), PUBLIC, { maxBytes: DEFAULT_FETCH_LIMITS.maxBytes, timeoutMs: DEFAULT_FETCH_LIMITS.timeoutMs });
  });

  it('refuses a name that resolves to a private address, without connecting', async () => {
    const d = deps({ resolve: jest.fn(async () => [{ address: '10.0.0.5', family: 4 as const }]) });
    const error = await failure(fetchCalendarText(GOOD_URL, d));
    expect(error.code).toBe('blocked_address');
    expect(d.get).not.toHaveBeenCalled();
  });

  it('refuses a name when ANY of its answers is private (a mix is how rebinding hides)', async () => {
    const d = deps({ resolve: jest.fn(async () => [PUBLIC, { address: '169.254.169.254', family: 4 as const }]) });
    expect((await failure(fetchCalendarText(GOOD_URL, d))).code).toBe('blocked_address');
    expect(d.get).not.toHaveBeenCalled();
  });

  it('refuses IPv6 loopback and IPv4-mapped answers', async () => {
    for (const address of ['::1', '::ffff:127.0.0.1']) {
      const d = deps({ resolve: jest.fn(async () => [{ address, family: 6 as const }]) });
      expect((await failure(fetchCalendarText(GOOD_URL, d))).code).toBe('blocked_address');
    }
  });

  it('says the website was not found when the name does not resolve or answers nothing', async () => {
    expect((await failure(fetchCalendarText(GOOD_URL, deps({ resolve: jest.fn(async () => Promise.reject(new Error('ENOTFOUND www.airbnb.com'))) })))).code).toBe('unreachable');
    expect((await failure(fetchCalendarText(GOOD_URL, deps({ resolve: jest.fn(async () => []) })))).code).toBe('unreachable');
  });

  it('follows a redirect and checks the new address from the start', async () => {
    const d = deps({
      responses: [{ status: 302, headers: { location: 'https://ical.example.org/feed.ics?t=1' }, body: Buffer.alloc(0) }, calendar('BEGIN:VCALENDAR\r\nEND:VCALENDAR')],
    });
    await expect(fetchCalendarText(GOOD_URL, d)).resolves.toContain('VCALENDAR');
    expect(d.resolve).toHaveBeenCalledTimes(2);
    expect(d.resolve.mock.calls[1]).toEqual(['ical.example.org']);
  });

  it.each([
    ['plain http', 'http://ical.example.org/feed.ics'],
    ['an IP number', 'https://127.0.0.1/feed.ics'],
    ['the metadata address', 'https://169.254.169.254/latest/meta-data'],
    ['localhost', 'https://localhost/feed.ics'],
    ['another port', 'https://ical.example.org:8443/feed.ics'],
    ['a file', 'file:///etc/passwd'],
  ])('refuses a redirect to %s', async (_name, location) => {
    const d = deps({ responses: [{ status: 301, headers: { location }, body: Buffer.alloc(0) }] });
    const error = await failure(fetchCalendarText(GOOD_URL, d));
    expect(['invalid_link', 'blocked_address']).toContain(error.code);
    expect(d.get).toHaveBeenCalledTimes(1);
  });

  it('refuses a redirect to a name that resolves to a private address', async () => {
    const resolve = jest.fn(async (host: string) => (host === 'www.airbnb.com' ? [PUBLIC] : [{ address: '192.168.0.10', family: 4 as const }]));
    const d = deps({ resolve, responses: [{ status: 302, headers: { location: 'https://evil.example.org/x.ics' }, body: Buffer.alloc(0) }] });
    expect((await failure(fetchCalendarText(GOOD_URL, d))).code).toBe('blocked_address');
    expect(d.get).toHaveBeenCalledTimes(1);
  });

  it('gives up after three redirects', async () => {
    const hop = { status: 302, headers: { location: 'https://ical.example.org/again.ics' }, body: Buffer.alloc(0) };
    const d = deps({ responses: [hop, hop, hop, hop, hop] });
    expect((await failure(fetchCalendarText(GOOD_URL, d))).code).toBe('too_many_redirects');
    expect(d.get).toHaveBeenCalledTimes(4);
  });

  it('refuses a redirect with no place to go', async () => {
    const d = deps({ responses: [{ status: 302, headers: {}, body: Buffer.alloc(0) }] });
    expect((await failure(fetchCalendarText(GOOD_URL, d))).code).toBe('refused');
  });

  it.each([401, 403, 404, 410])('explains a %s as a link that may be wrong or switched off', async (status) => {
    const d = deps({ responses: [{ status, headers: {}, body: Buffer.alloc(0) }] });
    const error = await failure(fetchCalendarText(GOOD_URL, d));
    expect(error.code).toBe('refused');
    expect(error.message).toContain('wrong');
  });

  it('treats a server error as unreachable for now', async () => {
    expect((await failure(fetchCalendarText(GOOD_URL, deps({ responses: [{ status: 503, headers: {}, body: Buffer.alloc(0) }] })))).code).toBe('unreachable');
  });

  it('refuses a web page where a calendar was expected', async () => {
    const d = deps({ responses: [{ status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: Buffer.from('<html>login</html>') }] });
    expect((await failure(fetchCalendarText(GOOD_URL, d))).code).toBe('not_calendar');
  });

  it.each(['text/calendar', 'text/plain; charset=utf-8', 'application/octet-stream', 'TEXT/CALENDAR'])('accepts the content type %s', async (type) => {
    const d = deps({ responses: [{ status: 200, headers: { 'content-type': type }, body: Buffer.from('BEGIN:VCALENDAR') }] });
    await expect(fetchCalendarText(GOOD_URL, d)).resolves.toBe('BEGIN:VCALENDAR');
  });

  it('accepts an answer without a content type (the file itself is checked next)', async () => {
    const d = deps({ responses: [{ status: 200, headers: {}, body: Buffer.from('BEGIN:VCALENDAR') }] });
    await expect(fetchCalendarText(GOOD_URL, d)).resolves.toBe('BEGIN:VCALENDAR');
  });

  it('passes a transport failure on, and never puts the address or its token in an error', async () => {
    const attempts: (() => Promise<unknown>)[] = [
      () => fetchCalendarText(GOOD_URL, deps({ resolve: jest.fn(async () => [{ address: '10.0.0.5', family: 4 as const }]) })),
      () => fetchCalendarText(GOOD_URL, deps({ resolve: jest.fn(async () => Promise.reject(new Error(`ENOTFOUND ${GOOD_URL}`))) })),
      () => fetchCalendarText(GOOD_URL, deps({ responses: [{ status: 404, headers: {}, body: Buffer.alloc(0) }] })),
      () => fetchCalendarText(GOOD_URL, deps({ responses: [{ status: 200, headers: { 'content-type': 'text/html' }, body: Buffer.alloc(0) }] })),
      () => fetchCalendarText(`http://www.airbnb.com/c.ics?${SECRET}`, deps()),
      () => fetchCalendarText(`https://user:pw@www.airbnb.com/c.ics?${SECRET}`, deps()),
      () => fetchCalendarText(`https://10.0.0.1/c.ics?${SECRET}`, deps()),
    ];
    for (const attempt of attempts) {
      const error = await failure(attempt());
      expect(error.message).not.toContain('top-secret');
      expect(error.message).not.toContain('airbnb.com');
      expect(error.message).not.toContain('10.0.0');
      expect(error.stack ?? '').not.toContain('top-secret');
    }
  });

  it('only reads the allowed hosts when a list is set, and the check also applies to a redirect', async () => {
    const d = deps({ allowedHosts: ['airbnb.com'], responses: [{ status: 302, headers: { location: 'https://other.example.org/x.ics' }, body: Buffer.alloc(0) }] });
    expect((await failure(fetchCalendarText(GOOD_URL, d))).code).toBe('invalid_link');
    expect((await failure(fetchCalendarText('https://www.example.org/x.ics', deps({ allowedHosts: ['airbnb.com'] })))).code).toBe('invalid_link');
  });
});

// --- The real transport, with node:https faked ---

// The factory only calls `mockRequest` when a request is made, so it is safe that the variable is created below the import.
const mockRequest = jest.fn();
jest.mock('node:https', () => ({ request: (...args: unknown[]): unknown => mockRequest(...args) }));
const https = { request: mockRequest };

class FakeRequest extends EventEmitter {
  public destroyed = false;
  public ended = false;
  public destroy(): void {
    this.destroyed = true;
  }
  public end(): void {
    this.ended = true;
  }
}

class FakeResponse extends EventEmitter {
  public statusCode = 200;
  public headers: Record<string, string | string[] | undefined> = { 'content-type': 'text/calendar' };
  public destroyed = false;
  public destroy(): void {
    this.destroyed = true;
  }
}

describe('httpsTransport', () => {
  const url = new URL(GOOD_URL);
  const limits = { maxBytes: 100, timeoutMs: 50 };

  function start(): { request: FakeRequest; options: () => Record<string, unknown>; respond: (response: FakeResponse) => void; result: Promise<TransportResponse> } {
    const request = new FakeRequest();
    let onResponse: (response: FakeResponse) => void = () => undefined;
    let used: Record<string, unknown> = {};
    https.request.mockImplementation((options: Record<string, unknown>, callback: (response: FakeResponse) => void) => {
      used = options;
      onResponse = callback;
      return request;
    });
    const result = httpsTransport.get(url, PUBLIC, limits);
    return { request, options: () => used, respond: (response) => onResponse(response), result };
  }

  afterEach(() => https.request.mockReset());

  it('connects to the checked address (both lookup styles), over https on 443, asking for plain bytes', async () => {
    const { request, options, respond, result } = start();
    const lookup = options().lookup as (name: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) => void;
    const single = jest.fn();
    lookup('www.airbnb.com', {}, single);
    expect(single).toHaveBeenCalledWith(null, '93.184.216.34', 4);
    const many = jest.fn();
    lookup('www.airbnb.com', { all: true }, many);
    expect(many).toHaveBeenCalledWith(null, [{ address: '93.184.216.34', family: 4 }]);
    expect(options()).toMatchObject({ protocol: 'https:', hostname: 'www.airbnb.com', port: 443, method: 'GET' });
    expect((options().headers as Record<string, string>)['Accept-Encoding']).toBe('identity');
    expect(request.ended).toBe(true);

    const response = new FakeResponse();
    respond(response);
    response.emit('data', Buffer.from('BEGIN:VCALENDAR'));
    response.emit('end');
    await expect(result).resolves.toMatchObject({ status: 200, body: Buffer.from('BEGIN:VCALENDAR') });
  });

  it('stops a file that grows past the size limit', async () => {
    const { request, respond, result } = start();
    const response = new FakeResponse();
    respond(response);
    response.emit('data', Buffer.alloc(60));
    response.emit('data', Buffer.alloc(60));
    await expect(result).rejects.toMatchObject({ code: 'too_large' });
    expect(request.destroyed).toBe(true);
    expect(response.destroyed).toBe(true);
  });

  it('gives up when the other site is too slow', async () => {
    const { request, result } = start();
    await expect(result).rejects.toMatchObject({ code: 'timeout' });
    expect(request.destroyed).toBe(true);
  });

  it('refuses an answer in a compressed form it did not ask for', async () => {
    const { respond, result } = start();
    const response = new FakeResponse();
    response.headers['content-encoding'] = 'gzip';
    respond(response);
    await expect(result).rejects.toMatchObject({ code: 'not_calendar' });
    expect(response.destroyed).toBe(true);
  });

  it('turns a connection error into a plain "could not be reached" without the cause', async () => {
    const { request, result } = start();
    request.emit('error', new Error(`connect ECONNREFUSED ${GOOD_URL}`));
    const error = await result.catch((caught: unknown) => caught as CalendarFetchError);
    expect(error).toMatchObject({ code: 'unreachable' });
    expect((error as Error).message).not.toContain('top-secret');
  });
});
