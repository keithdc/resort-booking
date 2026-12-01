/**
 * @file apps/api/src/modules/calendar-sync/calendar-sync.job.spec.ts
 * @feature calendar-sync
 */

import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Client, type PoolClient } from 'pg';
import { DatabaseService } from '../../shared/database/database.service';
import { CalendarLinksRepository } from './calendar-links.repository';
import { CALENDAR_SYNC_LOCK_KEY, CalendarSyncJob } from './calendar-sync.job';
import { CalendarSyncService } from './calendar-sync.service';
import type { CalendarLinkRow } from './calendar-sync.types';

const later = Date.now() + 120_000;

function link(id: string): CalendarLinkRow {
  return { id } as CalendarLinkRow;
}

describe('CalendarSyncJob', () => {
  const listDue = jest.fn();
  const syncLink = jest.fn();
  const query = jest.fn();
  let locked = true;

  async function build(env: Record<string, string> = {}): Promise<CalendarSyncJob> {
    const connection: PoolClient = Object.assign(new Client(), { release: (): void => undefined, query });
    const moduleRef = await Test.createTestingModule({
      providers: [
        CalendarSyncJob,
        { provide: ConfigService, useValue: new ConfigService(env) },
        { provide: CalendarLinksRepository, useValue: { listDue } },
        { provide: CalendarSyncService, useValue: { syncLink } },
        { provide: DatabaseService, useValue: { withClient: <T>(fn: (client: PoolClient) => Promise<T>): Promise<T> => fn(connection) } },
      ],
    }).compile();
    return moduleRef.get(CalendarSyncJob);
  }

  beforeEach(() => {
    jest.resetAllMocks();
    locked = true;
    query.mockImplementation(async (text: string) => (text.includes('pg_try_advisory_lock') ? { rows: [{ locked }] } : { rows: [] }));
    listDue.mockResolvedValue([link('a'), link('b'), link('c')]);
    syncLink.mockResolvedValue({ ok: true });
  });

  it('reads every link that is due, one after the other, and gives the lock back', async () => {
    const job = await build();
    syncLink.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });

    const pass = await job.run(later);

    expect(pass).toEqual({ skipped: false, read: 3, failed: 1 });
    expect(syncLink.mock.calls.map((call) => (call[0] as CalendarLinkRow).id)).toEqual(['a', 'b', 'c']);
    expect(query).toHaveBeenCalledWith('SELECT pg_try_advisory_lock($1) AS locked', [CALENDAR_SYNC_LOCK_KEY]);
    expect(query).toHaveBeenCalledWith('SELECT pg_advisory_unlock($1)', [CALENDAR_SYNC_LOCK_KEY]);
  });

  it('asks for links due after 15 minutes by default, or the configured number (5 to 120)', async () => {
    await (await build()).run(later);
    expect(listDue).toHaveBeenLastCalledWith(15, 50);
    await (await build({ CALENDAR_SYNC_INTERVAL_MINUTES: '30' })).run(later);
    expect(listDue).toHaveBeenLastCalledWith(30, 50);
    for (const bad of ['1', '500', 'soon', '']) {
      await (await build({ CALENDAR_SYNC_INTERVAL_MINUTES: bad })).run(later);
      expect(listDue).toHaveBeenLastCalledWith(15, 50);
    }
  });

  it('waits 30 seconds after the server starts', async () => {
    const job = await build();
    expect(await job.run(Date.now())).toEqual({ skipped: true, read: 0, failed: 0 });
    expect(listDue).not.toHaveBeenCalled();
  });

  it('does nothing when switched off', async () => {
    const job = await build({ CALENDAR_SYNC_ENABLED: 'false' });
    expect(await job.run(later)).toEqual({ skipped: true, read: 0, failed: 0 });
    expect(query).not.toHaveBeenCalled();
  });

  it('does nothing when another instance holds the lock', async () => {
    locked = false;
    const job = await build();
    expect(await job.run(later)).toEqual({ skipped: true, read: 0, failed: 0 });
    expect(listDue).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalledWith('SELECT pg_advisory_unlock($1)', expect.anything());
  });

  it('never runs two passes at once on one instance', async () => {
    const job = await build();
    let finish: (links: CalendarLinkRow[]) => void = () => undefined;
    listDue.mockImplementation(() => new Promise<CalendarLinkRow[]>((resolve) => { finish = resolve; }));

    const first = job.run(later);
    await new Promise((resolve) => setImmediate(resolve));
    // The first pass is still waiting for its list: a second one starts nothing.
    expect(await job.run(later)).toEqual({ skipped: true, read: 0, failed: 0 });
    expect(listDue).toHaveBeenCalledTimes(1);

    finish([]);
    expect(await first).toEqual({ skipped: false, read: 0, failed: 0 });
    // And once it is over, the next pass can run.
    listDue.mockResolvedValue([]);
    expect((await job.run(later)).skipped).toBe(false);
  });

  it('never throws: a failing pass is logged and the lock is still given back', async () => {
    const job = await build();
    // The failure is expected here: the log line is checked instead of printed into the test output.
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation((): void => undefined);
    listDue.mockRejectedValue(new Error('db down'));
    await expect(job.run(later)).resolves.toEqual({ skipped: true, read: 0, failed: 0 });
    expect(query).toHaveBeenCalledWith('SELECT pg_advisory_unlock($1)', [CALENDAR_SYNC_LOCK_KEY]);
    expect(logged).toHaveBeenCalledWith('Calendar sync pass failed; it will retry', 'db down');
    logged.mockRestore();
  });
});
