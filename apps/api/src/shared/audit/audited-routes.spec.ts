/**
 * @file apps/api/src/shared/audit/audited-routes.spec.ts
 * @shared Every @Audited route is atomic (action and audit row in one transaction) except the ones listed here
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Routes that cannot be atomic, with the reason. Adding one needs a reason and a line in docs/13. */
const NOT_ATOMIC: Readonly<Record<string, string>> = {
  'refund.retried': 'waits for the payment provider before it knows the outcome; the row is written after, best effort',
};

function controllerFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name): string[] => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      return controllerFiles(path);
    }
    return name.endsWith('.controller.ts') ? [path] : [];
  });
}

describe('@Audited routes', () => {
  const root = join(__dirname, '..', '..');
  const sources = controllerFiles(root).map((path): { path: string; text: string } => ({ path, text: readFileSync(path, 'utf8') }));
  const decorators = sources.flatMap(({ path, text }): { path: string; action: string; atomic: boolean }[] =>
    [...text.matchAll(/@Audited\(\{([\s\S]*?)\}\)\n/g)].map((match): { path: string; action: string; atomic: boolean } => {
      const body = match[1] ?? '';
      return { path, action: /action:\s*'([^']+)'/.exec(body)?.[1] ?? '', atomic: !/atomic:\s*false/.test(body) };
    }),
  );

  it('finds the audited routes (so this test cannot pass by finding none)', () => {
    expect(decorators.length).toBeGreaterThan(15);
    expect(decorators.every((entry) => entry.action !== '')).toBe(true);
  });

  it('keeps every route atomic except the listed ones', () => {
    const notAtomic = decorators.filter((entry) => !entry.atomic).map((entry) => entry.action).sort();
    expect(notAtomic).toEqual(Object.keys(NOT_ATOMIC).sort());
  });
});
