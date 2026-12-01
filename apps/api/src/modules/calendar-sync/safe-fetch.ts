/**
 * @file apps/api/src/modules/calendar-sync/safe-fetch.ts
 * @feature calendar-sync
 * @dependencies node:https, node:dns, node:net
 * Reads a calendar address a member of staff typed in, without letting that address turn the server into a tool for
 * reaching private systems (SSRF, docs/13 section 15):
 *   - https only, no user name or password, no odd port, no IP number, no "internal" names;
 *   - the name is resolved here, EVERY answer must be a public address (loopback, private, link-local, multicast,
 *     cloud metadata and the IPv6 forms that carry an IPv4 address are refused), and the connection is then made to the
 *     address that was checked, so the name cannot point somewhere else a moment later (DNS rebinding);
 *   - a redirect is followed at most 3 times and each hop is checked from the start;
 *   - a short time limit, a size limit while the file arrives, and a sanity check on what came back;
 *   - an error never contains the address (it carries a secret token): only a plain sentence and a code.
 * The network is behind two small interfaces (`resolve` and `transport`) so tests never touch it.
 */

import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';

export type CalendarFetchErrorCode =
  | 'invalid_link'
  | 'blocked_address'
  | 'unreachable'
  | 'timeout'
  | 'refused'
  | 'not_calendar'
  | 'too_large'
  | 'too_many_redirects';

/** What went wrong, in words for the admin. The message never holds the address. */
export class CalendarFetchError extends Error {
  public constructor(
    public readonly code: CalendarFetchErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CalendarFetchError';
  }
}

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export interface FetchLimits {
  maxBytes: number;
  timeoutMs: number;
  maxRedirects: number;
}

export const DEFAULT_FETCH_LIMITS: FetchLimits = { maxBytes: 2 * 1024 * 1024, timeoutMs: 10_000, maxRedirects: 3 };

export interface TransportResponse {
  status: number;
  headers: Readonly<Record<string, string | undefined>>;
  body: Buffer;
}

/** One request to one checked address. The real one is `httpsTransport`. */
export interface CalendarTransport {
  get(url: URL, address: ResolvedAddress, limits: Pick<FetchLimits, 'maxBytes' | 'timeoutMs'>): Promise<TransportResponse>;
}

export interface FetchDependencies {
  resolve(hostname: string): Promise<ResolvedAddress[]>;
  transport: CalendarTransport;
  /** When set, only these hosts (and their subdomains) are read. */
  allowedHosts?: readonly string[];
}

// --- Which addresses count as public ---

const blocked = new BlockList();
for (const [network, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(network, bits, 'ipv4');
}
for (const [network, bits] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 32],
  ['2001:db8::', 32],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const) {
  blocked.addSubnet(network, bits, 'ipv6');
}

/** The 16 bytes of an IPv6 address (with "::" and a dotted IPv4 tail handled), or null when it is not one. */
function ipv6Bytes(text: string): Uint8Array | null {
  let value = text.toLowerCase();
  const zone = value.indexOf('%');
  if (zone >= 0) {
    value = value.slice(0, zone);
  }
  const dotted = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(value);
  if (dotted !== null) {
    const parts = (dotted[2] ?? '').split('.').map(Number);
    if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
      return null;
    }
    const high = (((parts[0] ?? 0) << 8) | (parts[1] ?? 0)).toString(16);
    const low = (((parts[2] ?? 0) << 8) | (parts[3] ?? 0)).toString(16);
    value = `${dotted[1] ?? ''}${high}:${low}`;
  }
  const halves = value.split('::');
  if (halves.length > 2) {
    return null;
  }
  const head = (halves[0] ?? '') === '' ? [] : (halves[0] ?? '').split(':');
  const tail = halves.length === 2 ? ((halves[1] ?? '') === '' ? [] : (halves[1] ?? '').split(':')) : [];
  const missing = 8 - head.length - tail.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0 || (halves.length === 2 && missing < 1)) {
    return null;
  }
  const groups = [...head, ...Array.from({ length: halves.length === 2 ? missing : 0 }, () => '0'), ...tail];
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) {
    return null;
  }
  const bytes = new Uint8Array(16);
  groups.forEach((group, index) => {
    const number = parseInt(group, 16);
    bytes[index * 2] = number >> 8;
    bytes[index * 2 + 1] = number & 255;
  });
  return bytes;
}

const dotted = (bytes: Uint8Array, from: number): string => `${String(bytes[from])}.${String(bytes[from + 1])}.${String(bytes[from + 2])}.${String(bytes[from + 3])}`;

/**
 * True only for an address on the public internet. An IPv6 address that carries an IPv4 one (mapped, NAT64, 6to4) is judged
 * by the IPv4 inside it; anything that cannot be read is refused.
 */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    return !blocked.check(address, 'ipv4');
  }
  if (family === 6) {
    const bytes = ipv6Bytes(address);
    if (bytes === null) {
      return false;
    }
    const zeros = (count: number): boolean => bytes.slice(0, count).every((byte) => byte === 0);
    if (zeros(10) && bytes[10] === 0xff && bytes[11] === 0xff) {
      return isPublicAddress(dotted(bytes, 12));
    }
    if (zeros(12)) {
      // IPv4-compatible (::a.b.c.d), deprecated: never a public host.
      return false;
    }
    if (bytes[0] === 0x00 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b && bytes.slice(4, 12).every((byte) => byte === 0)) {
      return isPublicAddress(dotted(bytes, 12));
    }
    if (bytes[0] === 0x20 && bytes[1] === 0x02) {
      return isPublicAddress(dotted(bytes, 2));
    }
    return !blocked.check(address, 'ipv6');
  }
  return false;
}

// --- The address itself ---

const MAX_URL_LENGTH = 2000;
const INTERNAL_NAME = /(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|private)$/;

/**
 * A calendar address that is safe to try: https, a real host name, nothing else in it. Throws CalendarFetchError
 * (invalid_link) with a plain sentence. `allowedHosts` (when given) limits it to those hosts and their subdomains.
 */
export function validateCalendarUrl(raw: string, allowedHosts: readonly string[] = []): URL {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed.length > MAX_URL_LENGTH) {
    throw new CalendarFetchError('invalid_link', 'Paste the full calendar address the other site gave you.');
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new CalendarFetchError('invalid_link', 'That does not look like a web address.');
  }
  if (url.protocol !== 'https:') {
    throw new CalendarFetchError('invalid_link', 'The address must start with https://.');
  }
  if (url.username !== '' || url.password !== '') {
    throw new CalendarFetchError('invalid_link', 'The address must not contain a user name or password.');
  }
  if (url.port !== '' && url.port !== '443') {
    throw new CalendarFetchError('invalid_link', 'The address must use the normal secure port.');
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host === '' || isIP(host) !== 0 || host.startsWith('[') || !host.includes('.') || INTERNAL_NAME.test(host)) {
    throw new CalendarFetchError('invalid_link', 'Use the web address the other site gave you, not an IP number or an internal name.');
  }
  const allowed = allowedHosts.map((name) => name.trim().toLowerCase()).filter((name) => name !== '');
  if (allowed.length > 0 && !allowed.some((name) => host === name || host.endsWith(`.${name}`))) {
    throw new CalendarFetchError('invalid_link', 'This address is not on the allowed list: calendars from that website are not accepted here yet. Ask whoever runs this system to add it.');
  }
  return url;
}

// --- Fetching ---

const ACCEPTED_TYPES = /^(text\/calendar|text\/plain|application\/octet-stream|application\/ics|application\/calendar|text\/x-vcalendar)\b/i;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/** Resolves a name through the system resolver; every answer is returned so each can be checked. */
export async function resolveHost(hostname: string): Promise<ResolvedAddress[]> {
  const answers = await dnsLookup(hostname, { all: true, verbatim: true });
  return answers.flatMap((answer): ResolvedAddress[] => (answer.family === 4 || answer.family === 6 ? [{ address: answer.address, family: answer.family }] : []));
}

/**
 * The calendar's text. Throws CalendarFetchError for every way it can fail; the message is safe to show and to store.
 */
export async function fetchCalendarText(raw: string, deps: FetchDependencies, limits: FetchLimits = DEFAULT_FETCH_LIMITS): Promise<string> {
  let url = validateCalendarUrl(raw, deps.allowedHosts);
  for (let hop = 0; hop <= limits.maxRedirects; hop += 1) {
    let addresses: ResolvedAddress[];
    try {
      addresses = await deps.resolve(url.hostname);
    } catch {
      throw new CalendarFetchError('unreachable', 'That website could not be found. Check the address.');
    }
    if (addresses.length === 0) {
      throw new CalendarFetchError('unreachable', 'That website could not be found. Check the address.');
    }
    // Every answer must be public: a name that also points inside the network is refused whole.
    const first = addresses[0];
    if (first === undefined || addresses.some((answer) => !isPublicAddress(answer.address))) {
      throw new CalendarFetchError('blocked_address', 'That address leads to a private network, so it cannot be read.');
    }
    const response = await deps.transport.get(url, first, { maxBytes: limits.maxBytes, timeoutMs: limits.timeoutMs });
    if (REDIRECTS.has(response.status)) {
      const location = response.headers.location;
      if (location === undefined || location === '') {
        throw new CalendarFetchError('refused', 'The other site sent us somewhere we could not follow.');
      }
      let next: URL;
      try {
        next = new URL(location, url);
      } catch {
        throw new CalendarFetchError('refused', 'The other site sent us somewhere we could not follow.');
      }
      url = validateCalendarUrl(next.toString(), deps.allowedHosts);
      continue;
    }
    if (response.status === 401 || response.status === 403 || response.status === 404 || response.status === 410) {
      throw new CalendarFetchError('refused', 'The other site did not give the calendar. The link may be wrong, expired or switched off there.');
    }
    if (response.status !== 200) {
      throw new CalendarFetchError('unreachable', 'The other site could not give the calendar right now.');
    }
    const type = response.headers['content-type'];
    if (type !== undefined && !ACCEPTED_TYPES.test(type.trim())) {
      throw new CalendarFetchError('not_calendar', 'The address did not return a calendar file. It may be a web page: copy the calendar link, not the page address.');
    }
    return response.body.toString('utf8');
  }
  throw new CalendarFetchError('too_many_redirects', 'The other site sent us round in circles.');
}

/**
 * The real transport: one HTTPS request to the address that was checked (the name is kept only for the certificate and
 * the Host header). Stops at the size and time limits, and refuses an encoded answer it did not ask for.
 */
export const httpsTransport: CalendarTransport = {
  get(url, address, limits): Promise<TransportResponse> {
    return new Promise<TransportResponse>((resolve, reject) => {
      let settled = false;
      const finish = (action: () => void): void => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          action();
        }
      };
      const request = httpsRequest(
        {
          protocol: 'https:',
          hostname: url.hostname,
          port: 443,
          path: `${url.pathname}${url.search}`,
          method: 'GET',
          // The connection goes to the address that was checked, whatever the name resolves to now.
          lookup: (_name, options, callback): void => {
            // Newer Node versions ask for every answer (`all`) when they try both IP families.
            if (options.all === true) {
              callback(null, [{ address: address.address, family: address.family }]);
            } else {
              callback(null, address.address, address.family);
            }
          },
          headers: {
            'User-Agent': 'ResortBookingCalendarSync/1.0',
            Accept: 'text/calendar, text/plain;q=0.8, */*;q=0.1',
            'Accept-Encoding': 'identity',
          },
        },
        (response) => {
          const encoding = response.headers['content-encoding'];
          if (encoding !== undefined && encoding !== 'identity') {
            response.destroy();
            finish(() => reject(new CalendarFetchError('not_calendar', 'The other site sent the calendar in a form we cannot read.')));
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          response.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > limits.maxBytes) {
              response.destroy();
              request.destroy();
              finish(() => reject(new CalendarFetchError('too_large', 'The calendar file is too big to read.')));
              return;
            }
            chunks.push(chunk);
          });
          response.on('end', () => {
            const headers: Record<string, string | undefined> = {};
            for (const [name, value] of Object.entries(response.headers)) {
              headers[name] = Array.isArray(value) ? value[0] : value;
            }
            finish(() => resolve({ status: response.statusCode ?? 0, headers, body: Buffer.concat(chunks) }));
          });
          response.on('error', () => finish(() => reject(new CalendarFetchError('unreachable', 'The connection to the other site broke off.'))));
        },
      );
      const timer = setTimeout(() => {
        request.destroy();
        finish(() => reject(new CalendarFetchError('timeout', 'The other site took too long to answer.')));
      }, limits.timeoutMs);
      request.on('error', () => finish(() => reject(new CalendarFetchError('unreachable', 'The other site could not be reached.'))));
      request.end();
    });
  },
};
