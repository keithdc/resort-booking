/**
 * @file apps/api/src/shared/database/unit-of-work.spec.ts
 * @shared One transaction per staff action: savepoints for nested transactions, escape hatch, finished units
 */

import { Client, type PoolClient } from 'pg';
import { activeUnit, outsideUnit, queryInUnit, runInUnit, unitClient, type UnitStore } from './unit-of-work';

/** A stand-in connection: a real `pg` Client that never connects, with `query` replaced to record what is sent. */
function fakeClient(): { client: PoolClient; sent: string[] } {
  const sent: string[] = [];
  const base = new Client();
  const query = jest.fn((first: unknown): Promise<unknown> => {
    sent.push(typeof first === 'string' ? first : String((first as { text: string }).text));
    return Promise.resolve({ rows: [], rowCount: 0 });
  });
  const release = jest.fn();
  Object.assign(base, { query, release, processID: 4242 });
  // A Client is not a PoolClient (it has release); with `release` added it has the same members the code uses.
  return { client: Object.assign(base, { release }), sent };
}

function unit(): { store: UnitStore; sent: string[] } {
  const { client, sent } = fakeClient();
  return { store: { client, finished: false, depth: 0 }, sent };
}

describe('activeUnit and outsideUnit', () => {
  it('is only set inside runInUnit, and cleared inside outsideUnit', async () => {
    const { store } = unit();
    expect(activeUnit()).toBeNull();
    await runInUnit(store, async () => {
      expect(activeUnit()).toBe(store);
      await outsideUnit(async () => {
        expect(activeUnit()).toBeNull();
      });
      expect(activeUnit()).toBe(store);
    });
    expect(activeUnit()).toBeNull();
  });

  it('keeps the unit through awaits and timers started inside it', async () => {
    const { store } = unit();
    await runInUnit(store, async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 5));
      expect(activeUnit()).toBe(store);
    });
  });

  it('forgets a finished unit: work that outlives the action goes back to the pool', async () => {
    const { store } = unit();
    let later: UnitStore | null | undefined;
    await runInUnit(store, async () => {
      setTimeout(() => {
        later = activeUnit();
      }, 10);
    });
    store.finished = true;
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
    expect(later).toBeNull();
  });
});

describe('queries inside a unit', () => {
  it('runs plain queries on the unit\'s connection with their values', async () => {
    const { store, sent } = unit();
    await queryInUnit(store, 'SELECT $1', [1]);
    expect(sent).toEqual(['SELECT $1']);
  });

  it('turns a service\'s own BEGIN, COMMIT and ROLLBACK into savepoints, so only the unit ends the transaction', async () => {
    const { store, sent } = unit();
    const client = unitClient(store);

    await client.query('BEGIN');
    await client.query('UPDATE a SET x = 1');
    await client.query('COMMIT');
    await client.query('begin');
    await client.query('ROLLBACK');

    expect(sent).toEqual([
      'SAVEPOINT uow_1',
      'UPDATE a SET x = 1',
      'RELEASE SAVEPOINT uow_1',
      'SAVEPOINT uow_1',
      'ROLLBACK TO SAVEPOINT uow_1',
      'RELEASE SAVEPOINT uow_1',
    ]);
    expect(store.depth).toBe(0);
  });

  it('nests savepoints and ignores an unbalanced COMMIT or ROLLBACK', async () => {
    const { store, sent } = unit();
    const client = unitClient(store);

    await client.query('COMMIT');
    await client.query('ROLLBACK');
    await client.query('BEGIN');
    await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
    await client.query('COMMIT;');
    await client.query('COMMIT');

    expect(sent).toEqual(['SAVEPOINT uow_1', 'SAVEPOINT uow_2', 'RELEASE SAVEPOINT uow_2', 'RELEASE SAVEPOINT uow_1']);
  });

  it('does not rewrite a query that only contains the word BEGIN, or has values', async () => {
    const { store, sent } = unit();
    const client = unitClient(store);

    await client.query("SELECT 'BEGIN'");
    await client.query('UPDATE t SET note = $1', ['COMMIT']);

    expect(sent).toEqual(["SELECT 'BEGIN'", 'UPDATE t SET note = $1']);
  });

  it('makes release a no-op (the unit gives the connection back) and passes other members through', () => {
    const { store } = unit();
    const client = unitClient(store);
    client.release();
    expect((store.client.release as jest.Mock).mock.calls).toHaveLength(0);
    expect(Reflect.get(client, 'processID')).toBe(4242);
  });
});
