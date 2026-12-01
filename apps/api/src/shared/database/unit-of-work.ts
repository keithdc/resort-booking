/**
 * @file apps/api/src/shared/database/unit-of-work.ts
 * @shared One transaction for a whole staff action, with its audit row inside (docs/13 R6-05, Round 8)
 * @dependencies pg, node:async_hooks
 *
 * While a unit of work is open, every query made by the code that runs inside it (through `DatabaseService`) goes
 * through ONE connection in ONE transaction. A service that opens its own transaction (BEGIN ... COMMIT) gets a
 * savepoint instead, so it still commits or rolls back its own part but the whole action stays atomic. When the
 * action ends, the unit is marked finished: work that outlives the request (a background task started by a handler)
 * goes back to the normal pool and can never reach a connection that was given back.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import type { PoolClient, QueryResult } from 'pg';

/** The open transaction of the current action. `depth` counts the savepoints a service opened inside it. */
export interface UnitStore {
  readonly client: PoolClient;
  finished: boolean;
  depth: number;
}

const storage = new AsyncLocalStorage<UnitStore | undefined>();

/** The unit of work the current code runs in, or null (none open, or it already ended). */
export function activeUnit(): UnitStore | null {
  const store = storage.getStore();
  return store !== undefined && !store.finished ? store : null;
}

/** Runs `fn` with `store` as the current unit of work. */
export function runInUnit<T>(store: UnitStore, fn: () => Promise<T>): Promise<T> {
  return storage.run(store, fn);
}

/**
 * Runs `fn` OUTSIDE any open unit: its queries use the normal pool and are saved even when the action later fails.
 * For things that must survive a refused action: a failed-attempt counter, a replay guard, the audit row of a failure.
 */
export function outsideUnit<T>(fn: () => Promise<T>): Promise<T> {
  return storage.run(undefined, fn);
}

function emptyResult(command: string): QueryResult {
  return { command, rowCount: 0, oid: 0, fields: [], rows: [] };
}

function textOf(first: unknown): string | null {
  if (typeof first === 'string') {
    return first;
  }
  if (typeof first === 'object' && first !== null && 'text' in first && typeof (first as { text: unknown }).text === 'string') {
    return (first as { text: string }).text;
  }
  return null;
}

/**
 * Runs one query on the unit's connection. A plain BEGIN, COMMIT or ROLLBACK from a service becomes a savepoint,
 * its release, or a rollback to it, so only the outermost commit (made by the unit itself) ends the transaction.
 */
function run(store: UnitStore, args: unknown[]): Promise<QueryResult> {
  const query = store.client.query.bind(store.client) as (...rest: unknown[]) => Promise<QueryResult>;
  const text = textOf(args[0]);
  if (text !== null && args.length <= 1) {
    const verb = text.trim().replace(/;$/, '').trim().toUpperCase();
    if (verb === 'BEGIN' || verb.startsWith('BEGIN ') || verb === 'START TRANSACTION') {
      store.depth += 1;
      return query(`SAVEPOINT uow_${String(store.depth)}`);
    }
    if (verb === 'COMMIT' || verb === 'END') {
      if (store.depth === 0) {
        return Promise.resolve(emptyResult('COMMIT'));
      }
      const level = store.depth;
      store.depth -= 1;
      return query(`RELEASE SAVEPOINT uow_${String(level)}`);
    }
    if (verb === 'ROLLBACK') {
      if (store.depth === 0) {
        return Promise.resolve(emptyResult('ROLLBACK'));
      }
      const level = store.depth;
      store.depth -= 1;
      return query(`ROLLBACK TO SAVEPOINT uow_${String(level)}`).then(() => query(`RELEASE SAVEPOINT uow_${String(level)}`));
    }
  }
  return query(...args);
}

/**
 * The connection handed to code that asked for its own client while a unit is open: same connection, `release` does
 * nothing (the unit gives it back), and BEGIN, COMMIT and ROLLBACK are savepoints.
 */
export function unitClient(store: UnitStore): PoolClient {
  return new Proxy(store.client, {
    get(target, property): unknown {
      if (property === 'release') {
        return (): void => undefined;
      }
      if (property === 'query') {
        return (...args: unknown[]): Promise<QueryResult> => run(store, args);
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function' ? (value as (...rest: unknown[]) => unknown).bind(target) : value;
    },
  });
}

/** The unit's own queries, as `DatabaseService.query` makes them. */
export function queryInUnit(store: UnitStore, text: string, params: readonly unknown[]): Promise<QueryResult> {
  return run(store, [text, [...params]]);
}
