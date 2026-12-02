/**
 * @file packages/ui/src/security/demo-gate.test.ts
 * @shared Demo password gate
 */

import { describe, expect, it } from 'vitest';
import { checkDemoGate, DEMO_GATE_DENIED_HEADERS } from './demo-gate';

function basic(user: string, password: string): string {
  return `Basic ${btoa(`${user}:${password}`)}`;
}

describe('checkDemoGate', () => {
  it('is off unless both a user and a real password are set', () => {
    expect(checkDemoGate(null, undefined, undefined)).toBe('off');
    expect(checkDemoGate(null, 'demo', undefined)).toBe('off');
    expect(checkDemoGate(null, undefined, 'secret')).toBe('off');
    expect(checkDemoGate(null, '', 'secret')).toBe('off');
    expect(checkDemoGate(null, 'demo', '   ')).toBe('off');
  });

  it('lets the right user and password in', () => {
    expect(checkDemoGate(basic('demo', 'open sesame'), 'demo', 'open sesame')).toBe('allowed');
  });

  it('keeps colons in the password and accepts the scheme in any case', () => {
    expect(checkDemoGate(basic('demo', 'a:b:c'), 'demo', 'a:b:c')).toBe('allowed');
    expect(checkDemoGate(`basic ${btoa('demo:pw')}`, 'demo', 'pw')).toBe('allowed');
  });

  it('handles non-ASCII passwords', () => {
    const header = `Basic ${btoa(String.fromCharCode(...new TextEncoder().encode('demo:pässwörd')))}`;

    expect(checkDemoGate(header, 'demo', 'pässwörd')).toBe('allowed');
  });

  it('refuses a wrong user, a wrong password, a prefix of the password and a longer one', () => {
    expect(checkDemoGate(basic('other', 'pw'), 'demo', 'pw')).toBe('denied');
    expect(checkDemoGate(basic('demo', 'wrong'), 'demo', 'pw')).toBe('denied');
    expect(checkDemoGate(basic('demo', 'p'), 'demo', 'pw')).toBe('denied');
    expect(checkDemoGate(basic('demo', 'pwx'), 'demo', 'pw')).toBe('denied');
  });

  it('refuses a missing, malformed or non-basic header', () => {
    expect(checkDemoGate(null, 'demo', 'pw')).toBe('denied');
    expect(checkDemoGate('', 'demo', 'pw')).toBe('denied');
    expect(checkDemoGate('Bearer abc', 'demo', 'pw')).toBe('denied');
    expect(checkDemoGate('Basic !!!not-base64', 'demo', 'pw')).toBe('denied');
    expect(checkDemoGate(`Basic ${btoa('nocolon')}`, 'demo', 'pw')).toBe('denied');
  });

  it('asks the browser for a login and forbids caching the refusal', () => {
    expect(DEMO_GATE_DENIED_HEADERS['WWW-Authenticate']).toContain('Basic');
    expect(DEMO_GATE_DENIED_HEADERS['Cache-Control']).toBe('no-store');
  });
});
