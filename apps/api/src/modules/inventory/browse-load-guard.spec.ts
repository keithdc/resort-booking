/**
 * @file apps/api/src/modules/inventory/browse-load-guard.spec.ts
 * @feature inventory
 */

import { ConfigService } from '@nestjs/config';
import { ServerBusyException } from '../../shared/http/server-busy.exception';
import { BrowseLoadGuard, browseKey } from './browse-load-guard';

/** A piece of work the test finishes by hand. */
function pending<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: Error) => void } {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const guardWith = (max?: string): BrowseLoadGuard => new BrowseLoadGuard(new ConfigService(max === undefined ? {} : { BROWSE_MAX_CONCURRENT: max }));

describe('BrowseLoadGuard', () => {
  it('runs the work and gives back its answer', async () => {
    await expect(guardWith().run('a', () => Promise.resolve(42))).resolves.toBe(42);
  });

  it('lets identical requests that overlap share one run and one answer', async () => {
    const guard = guardWith();
    const work = pending<string>();
    const query = jest.fn(() => work.promise);

    const first = guard.run('same', query);
    const second = guard.run('same', query);
    const third = guard.run('same', query);
    work.resolve('rows');

    await expect(Promise.all([first, second, third])).resolves.toEqual(['rows', 'rows', 'rows']);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('keeps nothing once the run is over: the next identical request asks again (never an old answer)', async () => {
    const guard = guardWith();
    const query = jest.fn().mockResolvedValueOnce('before a booking').mockResolvedValueOnce('after a booking');

    await expect(guard.run('same', query)).resolves.toBe('before a booking');
    await expect(guard.run('same', query)).resolves.toBe('after a booking');
    expect(query).toHaveBeenCalledTimes(2);
    expect(guard.active).toBe(0);
  });

  it('runs different requests separately', async () => {
    const guard = guardWith();
    const first = pending<string>();
    const second = pending<string>();

    const one = guard.run('a', () => first.promise);
    const two = guard.run('b', () => second.promise);
    expect(guard.active).toBe(2);
    first.resolve('A');
    second.resolve('B');

    await expect(Promise.all([one, two])).resolves.toEqual(['A', 'B']);
  });

  it('answers 503 with a retry time at once when the limit of different queries is reached, and does not start the work', async () => {
    const guard = guardWith('2');
    const hold = [pending<string>(), pending<string>()];
    const extra = jest.fn(() => Promise.resolve('x'));
    void guard.run('a', () => hold[0]!.promise);
    void guard.run('b', () => hold[1]!.promise);

    const refused = guard.run('c', extra);

    await expect(refused).rejects.toBeInstanceOf(ServerBusyException);
    await expect(refused).rejects.toMatchObject({ status: 503, retryAfterSeconds: 2, response: { code: 'SERVER_BUSY' } });
    expect(extra).not.toHaveBeenCalled();
    hold[0]!.resolve('a');
    hold[1]!.resolve('b');
  });

  it('still lets a request that matches a running one join it when the limit is full (it costs nothing)', async () => {
    const guard = guardWith('1');
    const work = pending<string>();
    const first = guard.run('a', () => work.promise);

    const joined = guard.run('a', () => Promise.resolve('never'));
    work.resolve('shared');

    await expect(Promise.all([first, joined])).resolves.toEqual(['shared', 'shared']);
  });

  it('frees the slot when a run ends, so the next one is not refused', async () => {
    const guard = guardWith('1');
    const work = pending<string>();
    const first = guard.run('a', () => work.promise);
    await expect(guard.run('b', () => Promise.resolve('x'))).rejects.toBeInstanceOf(ServerBusyException);

    work.resolve('done');
    await first;

    await expect(guard.run('b', () => Promise.resolve('now fine'))).resolves.toBe('now fine');
  });

  it('frees the slot and tells every waiting caller when the work fails', async () => {
    const guard = guardWith('1');
    const work = pending<string>();
    const first = guard.run('a', () => work.promise);
    const second = guard.run('a', () => Promise.resolve('never'));
    work.reject(new Error('database error'));

    await expect(first).rejects.toThrow('database error');
    await expect(second).rejects.toThrow('database error');
    expect(guard.active).toBe(0);
    await expect(guard.run('a', () => Promise.resolve('recovered'))).resolves.toBe('recovered');
  });

  it('reads BROWSE_MAX_CONCURRENT, and a bad value keeps the default of 8', async () => {
    const guard = guardWith('nonsense');
    const holds = Array.from({ length: 8 }, () => pending<string>());
    holds.forEach((hold, index) => void guard.run(`k${String(index)}`, () => hold.promise));

    await expect(guard.run('ninth', () => Promise.resolve('x'))).rejects.toBeInstanceOf(ServerBusyException);
    holds.forEach((hold) => hold.resolve('x'));
  });
});

describe('browseKey', () => {
  it('is the same for the same values in any order, and different for different values', () => {
    expect(browseKey('search', { checkIn: '2027-07-10', guestCount: 2 })).toBe(browseKey('search', { guestCount: 2, checkIn: '2027-07-10' }));
    expect(browseKey('search', { checkIn: '2027-07-10' })).not.toBe(browseKey('search', { checkIn: '2027-07-11' }));
    expect(browseKey('search', { a: 1 })).not.toBe(browseKey('quote', { a: 1 }));
  });

  it('ignores values that are not set', () => {
    expect(browseKey('search', { checkIn: 'x', propertySlug: undefined })).toBe(browseKey('search', { checkIn: 'x' }));
  });
});
