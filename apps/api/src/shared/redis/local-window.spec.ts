/**
 * @file apps/api/src/shared/redis/local-window.spec.ts
 * @shared In-memory fixed-window counter
 */

import { LocalWindowCounter } from './local-window';

describe('LocalWindowCounter', () => {
  let time = 1_000_000;
  const now = (): number => time;

  beforeEach(() => {
    time = 1_000_000;
  });

  it('counts hits inside a window and reports the seconds left', () => {
    const counter = new LocalWindowCounter(100, now);

    expect(counter.hit('a', 60)).toEqual({ count: 1, ttlSeconds: 60 });
    time += 10_000;
    expect(counter.hit('a', 60)).toEqual({ count: 2, ttlSeconds: 50 });
  });

  it('starts a new window once the old one is over', () => {
    const counter = new LocalWindowCounter(100, now);
    counter.hit('a', 60);
    counter.hit('a', 60);

    time += 60_000;

    expect(counter.hit('a', 60)).toEqual({ count: 1, ttlSeconds: 60 });
  });

  it('keeps keys apart', () => {
    const counter = new LocalWindowCounter(100, now);
    counter.hit('a', 60);
    counter.hit('a', 60);

    expect(counter.hit('b', 60).count).toBe(1);
  });

  it('drops finished windows so the map does not grow for ever', () => {
    const counter = new LocalWindowCounter(100, now);
    for (let index = 0; index < 50; index += 1) {
      counter.hit(`old-${String(index)}`, 10);
    }
    time += 20_000;

    counter.hit('new', 10);

    expect(counter.size).toBe(1);
  });

  it('never holds more keys than its cap: a flood of made-up callers drops the oldest', () => {
    const counter = new LocalWindowCounter(5, now);
    for (let index = 0; index < 50; index += 1) {
      counter.hit(`flood-${String(index)}`, 600);
    }

    expect(counter.size).toBe(5);
    // The newest survive, the oldest were dropped (their count starts again).
    expect(counter.hit('flood-49', 600).count).toBe(2);
    expect(counter.hit('flood-0', 600).count).toBe(1);
  });
});
