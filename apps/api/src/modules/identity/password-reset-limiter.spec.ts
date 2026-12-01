/**
 * @file apps/api/src/modules/identity/password-reset-limiter.spec.ts
 * @feature identity
 */

import { HttpException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { RedisService, type WindowState } from '../../shared/redis/redis.service';
import { PasswordResetLimiter, RESET_REQUEST_EMAIL_DEFAULT, RESET_REQUEST_IP_DEFAULT, RESET_USE_IP_DEFAULT } from './password-reset-limiter';

describe('PasswordResetLimiter', () => {
  const hitWindowWithTtl = jest.fn<Promise<WindowState>, [string, number]>();
  let limiter: PasswordResetLimiter;

  beforeEach(async () => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation((): void => undefined);
    hitWindowWithTtl.mockResolvedValue({ count: 1, ttlSeconds: 100 });
    const moduleRef = await Test.createTestingModule({
      providers: [
        PasswordResetLimiter,
        { provide: RedisService, useValue: { hitWindowWithTtl } },
        { provide: ConfigService, useValue: { get: (name: string): string | undefined => (name === 'IP_HASH_SALT' ? 'pepper' : undefined) } },
      ],
    }).compile();
    limiter = moduleRef.get(PasswordResetLimiter);
  });

  afterEach(() => jest.restoreAllMocks());

  it('counts a request per network and answers 429 past the limit, a limit that says nothing about any account', async () => {
    await limiter.checkRequestIp('203.0.113.7');
    expect(hitWindowWithTtl).toHaveBeenCalledWith('ratelimit:pwreset:request:ip:203.0.113.7', RESET_REQUEST_IP_DEFAULT.windowSeconds);

    hitWindowWithTtl.mockResolvedValueOnce({ count: RESET_REQUEST_IP_DEFAULT.limit + 1, ttlSeconds: 90 });
    await expect(limiter.checkRequestIp('203.0.113.7')).rejects.toMatchObject({ status: 429, response: { code: 'PASSWORD_RESET_RATE_LIMITED' } });
    await expect(limiter.checkRequestIp('203.0.113.7')).resolves.toBeUndefined();
  });

  it('counts an address as a hash, whatever its spelling, and allows it up to the limit', async () => {
    await expect(limiter.allowEmail('Ada@Example.com')).resolves.toBe(true);
    await limiter.allowEmail(' ada@example.com ');

    const keys = hitWindowWithTtl.mock.calls.map((call) => call[0]);
    expect(keys[0]).toMatch(/^ratelimit:pwreset:request:email:[0-9a-f]{64}$/);
    expect(keys.join()).not.toContain('example.com');
    expect(hitWindowWithTtl.mock.calls[0]?.[1]).toBe(RESET_REQUEST_EMAIL_DEFAULT.windowSeconds);
  });

  it('says no (never throws) past the per-address limit, so the answer to the caller can stay the same', async () => {
    hitWindowWithTtl.mockResolvedValueOnce({ count: RESET_REQUEST_EMAIL_DEFAULT.limit + 1, ttlSeconds: 90 });

    await expect(limiter.allowEmail('ada@example.com')).resolves.toBe(false);
  });

  it('fails closed for the address when Redis is down: no email, no error', async () => {
    hitWindowWithTtl.mockRejectedValue(new Error('redis down'));

    await expect(limiter.allowEmail('ada@example.com')).resolves.toBe(false);
  });

  it('limits opening and using links per network with 429', async () => {
    await limiter.checkUse('203.0.113.7');
    expect(hitWindowWithTtl).toHaveBeenCalledWith('ratelimit:pwreset:use:ip:203.0.113.7', RESET_USE_IP_DEFAULT.windowSeconds);

    hitWindowWithTtl.mockResolvedValueOnce({ count: RESET_USE_IP_DEFAULT.limit + 1, ttlSeconds: 90 });
    const failure = await limiter.checkUse('203.0.113.7').catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(HttpException);
  });
});
