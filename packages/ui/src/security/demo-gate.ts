/**
 * @file packages/ui/src/security/demo-gate.ts
 * @shared Optional password for a public demo (HTTP Basic), pure so it runs in Next middleware (edge runtime)
 */

/** The answer to send when the gate says no. Not cached anywhere. */
export const DEMO_GATE_DENIED_HEADERS: Readonly<Record<string, string>> = {
  'WWW-Authenticate': 'Basic realm="Demo", charset="UTF-8"',
  'Cache-Control': 'no-store',
};

export type DemoGateResult = 'off' | 'allowed' | 'denied';

/**
 * Compares two strings without stopping at the first difference, so the time taken says nothing about how much matched.
 */
function sameText(a: string, b: string): boolean {
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  }
  return difference === 0;
}

function decodeBasic(header: string | null): { user: string; password: string } | null {
  if (header === null || !/^basic /i.test(header)) {
    return null;
  }
  try {
    const bytes = Uint8Array.from(atob(header.slice(6).trim()), (char: string): number => char.charCodeAt(0));
    const text = new TextDecoder().decode(bytes);
    const colon = text.indexOf(':');
    return colon < 0 ? null : { user: text.slice(0, colon), password: text.slice(colon + 1) };
  } catch {
    return null;
  }
}

/**
 * The demo password. It is OFF unless BOTH the user and the password are set (and the password is not blank), so a normal
 * deployment never asks for one. When on, every request needs `Authorization: Basic <user:password>`.
 * `DEMO_GATE_USER` and `DEMO_GATE_PASSWORD` are the environment names the apps read.
 */
export function checkDemoGate(authorization: string | null, user: string | undefined, password: string | undefined): DemoGateResult {
  if (user === undefined || user === '' || password === undefined || password.trim() === '') {
    return 'off';
  }
  const given = decodeBasic(authorization);
  if (given === null) {
    return 'denied';
  }
  // Both comparisons always run, so a wrong user and a wrong password take the same time.
  const userOk = sameText(given.user, user);
  const passwordOk = sameText(given.password, password);
  return userOk && passwordOk ? 'allowed' : 'denied';
}
