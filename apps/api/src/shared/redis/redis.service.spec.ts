/**
 * @file apps/api/src/shared/redis/redis.service.spec.ts
 * @shared Redis client: timeouts, and the pause after a failed rate-limit call
 */

import { ConfigService } from '@nestjs/config';

const evalMock = jest.fn();
const connectMock = jest.fn();
const constructed = jest.fn();

jest.mock('ioredis', () => ({
  __esModule: true,
  default: class FakeRedis {
    public status = 'ready';

    public constructor(url: string, options: unknown) {
      constructed(url, options);
    }

    public eval = evalMock;
    public connect = connectMock;
    public disconnect = jest.fn();
  },
}));

import { RedisService } from './redis.service';

describe('RedisService', () => {
  let service: RedisService;

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(Date.parse('2030-01-01T00:00:00Z'));
    evalMock.mockReset();
    connectMock.mockReset();
    constructed.mockReset();
    service = new RedisService(new ConfigService({ REDIS_URL: 'redis://cache:6379' }));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('gives up on a connection or a command that never answers', () => {
    expect(constructed).toHaveBeenCalledWith(
      'redis://cache:6379',
      expect.objectContaining({ connectTimeout: 2_000, commandTimeout: 1_500, lazyConnect: true }),
    );
  });

  it('counts a hit and returns the count and time left', async () => {
    evalMock.mockResolvedValue([3, 41]);

    await expect(service.hitWindowWithTtl('k', 60)).resolves.toEqual({ count: 3, ttlSeconds: 41 });
  });

  it('after a failure, fails at once for 5 seconds instead of making each request wait out the timeout', async () => {
    evalMock.mockRejectedValueOnce(new Error('timeout'));
    await expect(service.hitWindowWithTtl('k', 60)).rejects.toThrow('timeout');

    evalMock.mockResolvedValue([1, 60]);
    await expect(service.hitWindowWithTtl('k', 60)).rejects.toThrow('paused');
    expect(evalMock).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(5_001);
    await expect(service.hitWindowWithTtl('k', 60)).resolves.toEqual({ count: 1, ttlSeconds: 60 });
  });
});
