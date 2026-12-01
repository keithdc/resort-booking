/**
 * @file apps/api/src/modules/identity/password-reset.service.spec.ts
 * @feature identity
 */

import { Logger } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { PasswordTooWeakException } from '../../shared/validation/password-too-weak.exception';
import { hashSessionToken } from './identity.password';
import { PasswordResetService, REQUEST_MIN_MILLISECONDS, type ResetContext } from './password-reset.service';
import type { OpenReset } from './password-reset.repository';

const CONTEXT: ResetContext = { ip: '203.0.113.7', requestId: 'req-1' };
const STAFF = { id: 'staff-1', organizationId: 'org-1', email: 'ada@example.com', fullName: 'Ada', active: true, passwordHash: 'x' };
const TOKEN = 'a'.repeat(64);

function build(options: { mailEnabled?: boolean; adminUrl?: string | undefined } = {}) {
  const resets = { issue: jest.fn(), findOpen: jest.fn(), complete: jest.fn(), purge: jest.fn() };
  const identityRepository = { findStaffByEmail: jest.fn() };
  const identity = { assertPasswordAcceptable: jest.fn() };
  const limiter = { checkRequestIp: jest.fn(), allowEmail: jest.fn(), checkUse: jest.fn() };
  const loginLimiter = { recordSuccess: jest.fn() };
  const mail = { enabled: options.mailEnabled ?? true, send: jest.fn() };
  const audit = { recordInTransaction: jest.fn(), hashIp: jest.fn((ip: string) => `hash-${ip}`) };
  const config = { get: (key: string): string | undefined => (key === 'ADMIN_APP_URL' ? ('adminUrl' in options ? options.adminUrl : 'https://admin.example.com') : undefined) };
  limiter.checkRequestIp.mockResolvedValue(undefined);
  limiter.allowEmail.mockResolvedValue(true);
  limiter.checkUse.mockResolvedValue(undefined);
  loginLimiter.recordSuccess.mockResolvedValue(undefined);
  resets.issue.mockResolvedValue(undefined);
  mail.send.mockResolvedValue({ status: 'sent', providerId: null });
  const service = new PasswordResetService(resets as never, identityRepository as never, identity as never, limiter as never, loginLimiter as never, mail as never, audit as never, config as never);
  return { service, resets, identityRepository, identity, limiter, loginLimiter, mail, audit };
}

describe('PasswordResetService', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation((): void => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation((): void => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation((): void => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  describe('request', () => {
    it('stores a hashed token, audits it, and emails a link with the token after the # for a real account', async () => {
      const { service, resets, identityRepository, mail, audit } = build();
      identityRepository.findStaffByEmail.mockResolvedValue(STAFF);

      await expect(service.request('  Ada@Example.com ', CONTEXT)).resolves.toEqual({ requested: true });
      await service.settled();

      expect(identityRepository.findStaffByEmail).toHaveBeenCalledWith('ada@example.com');
      const [staffId, tokenHash, expiresAt, ipHash, writeAudit] = resets.issue.mock.calls[0] as [string, string, Date, string | null, (client: PoolClient) => Promise<void>];
      expect(staffId).toBe('staff-1');
      expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(ipHash).toBe('hash-203.0.113.7');
      const minutes = (expiresAt.getTime() - Date.now()) / 60_000;
      expect(minutes).toBeGreaterThan(59);
      expect(minutes).toBeLessThanOrEqual(60);
      await writeAudit(Object.create(null) as PoolClient);
      expect(audit.recordInTransaction).toHaveBeenCalledWith(expect.anything(), { organizationId: 'org-1', staffUserId: 'staff-1' }, 'auth.password_reset_requested', {
        targetType: 'staff',
        targetId: 'staff-1',
        metadata: {},
      });
      const message = mail.send.mock.calls[0]?.[0] as { to: string; subject: string; text: string; html: string };
      expect(message.to).toBe('ada@example.com');
      expect(message.subject).toBe('Reset your password');
      const link = /https:\/\/admin\.example\.com\/reset-password#token=([0-9a-f]{64})/.exec(message.text);
      expect(link).not.toBeNull();
      // Only the hash is stored: the token in the link hashes to what was saved.
      expect(hashSessionToken(link?.[1] ?? '')).toBe(tokenHash);
    });

    it.each([
      ['an unknown address', null],
      ['a switched-off account', { ...STAFF, active: false }],
    ])('answers the same and does nothing for %s', async (_label, found) => {
      const { service, resets, identityRepository, mail } = build();
      identityRepository.findStaffByEmail.mockResolvedValue(found);

      await expect(service.request('nobody@example.com', CONTEXT)).resolves.toEqual({ requested: true });
      await service.settled();

      expect(resets.issue).not.toHaveBeenCalled();
      expect(mail.send).not.toHaveBeenCalled();
    });

    it('sends nothing but answers the same when the address is over its limit (or Redis is down)', async () => {
      const { service, resets, identityRepository, limiter, mail } = build();
      identityRepository.findStaffByEmail.mockResolvedValue(STAFF);
      limiter.allowEmail.mockResolvedValue(false);

      await expect(service.request('ada@example.com', CONTEXT)).resolves.toEqual({ requested: true });
      await service.settled();

      expect(resets.issue).not.toHaveBeenCalled();
      expect(mail.send).not.toHaveBeenCalled();
    });

    it('lets a network that asks too often get its 429 before anything else happens', async () => {
      const { service, identityRepository, limiter } = build();
      limiter.checkRequestIp.mockRejectedValue(new Error('limited'));

      await expect(service.request('ada@example.com', CONTEXT)).rejects.toThrow('limited');
      expect(identityRepository.findStaffByEmail).not.toHaveBeenCalled();
    });

    it('answers the same when the database fails, and logs the kind of failure but no address', async () => {
      const { service, identityRepository } = build();
      identityRepository.findStaffByEmail.mockRejectedValue(new Error('connection to ada@example.com failed'));

      await expect(service.request('ada@example.com', CONTEXT)).resolves.toEqual({ requested: true });

      const logged = (Logger.prototype.error as jest.Mock).mock.calls.flat().join(' ');
      expect(logged).not.toContain('ada@example.com');
    });

    it('answers the same when the mail provider fails, and never logs the link', async () => {
      const { service, identityRepository, mail } = build();
      identityRepository.findStaffByEmail.mockResolvedValue(STAFF);
      mail.send.mockResolvedValue({ status: 'failed', errorClass: 'http_422' });

      await expect(service.request('ada@example.com', CONTEXT)).resolves.toEqual({ requested: true });
      await service.settled();

      const logged = [...(Logger.prototype.warn as jest.Mock).mock.calls, ...(Logger.prototype.error as jest.Mock).mock.calls].flat().join(' ');
      expect(logged).toContain('http_422');
      expect(logged).not.toMatch(/reset-password|[0-9a-f]{64}|ada@example\.com/);
    });

    it('without email set up: still answers the same, keeps the token, and logs a plain warning with no address or link', async () => {
      const { service, resets, identityRepository, mail } = build({ mailEnabled: false });
      identityRepository.findStaffByEmail.mockResolvedValue(STAFF);

      await expect(service.request('ada@example.com', CONTEXT)).resolves.toEqual({ requested: true });

      expect(mail.send).not.toHaveBeenCalled();
      expect(resets.issue).toHaveBeenCalledTimes(1);
      const warned = (Logger.prototype.warn as jest.Mock).mock.calls.flat().join(' ');
      expect(warned).toContain('email is not configured');
      expect(warned).not.toMatch(/reset-password|ada@example\.com/);
    });

    it('takes about the same time for every address: never faster than the floor', async () => {
      jest.useFakeTimers();
      try {
        const { service, identityRepository } = build();
        identityRepository.findStaffByEmail.mockResolvedValue(null);
        let done = false;
        const pending = service.request('nobody@example.com', CONTEXT).then(() => {
          done = true;
        });
        await jest.advanceTimersByTimeAsync(REQUEST_MIN_MILLISECONDS - 50);
        expect(done).toBe(false);
        await jest.advanceTimersByTimeAsync(100);
        await pending;
        expect(done).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('preview', () => {
    it('gives only the sign-in email for an open link', async () => {
      const { service, resets, limiter } = build();
      resets.findOpen.mockResolvedValue({ tokenId: 't', staffUserId: 'staff-1', organizationId: 'org-1', email: 'ada@example.com' } satisfies OpenReset);

      await expect(service.preview(TOKEN, CONTEXT)).resolves.toEqual({ email: 'ada@example.com' });
      expect(resets.findOpen).toHaveBeenCalledWith(hashSessionToken(TOKEN));
      expect(limiter.checkUse).toHaveBeenCalledWith('203.0.113.7');
    });

    it('answers 404 for an unknown, used, replaced or expired link', async () => {
      const { service, resets } = build();
      resets.findOpen.mockResolvedValue(null);

      await expect(service.preview(TOKEN, CONTEXT)).rejects.toMatchObject({ status: 404, response: { code: 'PASSWORD_RESET_INVALID' } });
    });
  });

  describe('complete', () => {
    const OPEN: OpenReset = { tokenId: 't', staffUserId: 'staff-1', organizationId: 'org-1', email: 'ada@example.com' };

    it('checks the password rule, stores a hash (never the password), ends the sessions, audits in the same transaction and lifts a sign-in lock', async () => {
      const { service, resets, identity, audit, loginLimiter } = build();
      resets.findOpen.mockResolvedValue(OPEN);
      resets.complete.mockImplementation(async (_hash: string, _passwordHash: string, writeAudit: (client: PoolClient, who: OpenReset, ended: number) => Promise<void>) => {
        await writeAudit(Object.create(null) as PoolClient, OPEN, 2);
        return OPEN;
      });

      await expect(service.complete(TOKEN, 'Correct-Horse-9', CONTEXT)).resolves.toEqual({ reset: true });

      expect(identity.assertPasswordAcceptable).toHaveBeenCalledWith('Correct-Horse-9', 'ada@example.com');
      const [tokenHash, passwordHash] = resets.complete.mock.calls[0] as [string, string];
      expect(tokenHash).toBe(hashSessionToken(TOKEN));
      expect(passwordHash).not.toContain('Correct-Horse-9');
      expect(passwordHash).toMatch(/^scrypt/);
      expect(audit.recordInTransaction).toHaveBeenCalledWith(expect.anything(), { organizationId: 'org-1', staffUserId: 'staff-1' }, 'auth.password_reset_completed', {
        targetType: 'staff',
        targetId: 'staff-1',
        metadata: { sessionsEnded: 2 },
      });
      expect(loginLimiter.recordSuccess).toHaveBeenCalledWith('ada@example.com');
    });

    it('refuses a weak password without using the link', async () => {
      const { service, resets, identity } = build();
      resets.findOpen.mockResolvedValue(OPEN);
      identity.assertPasswordAcceptable.mockImplementation(() => {
        throw new PasswordTooWeakException(['Use at least 10 characters']);
      });

      await expect(service.complete(TOKEN, 'short', CONTEXT)).rejects.toMatchObject({ response: { code: 'PASSWORD_TOO_WEAK' } });
      expect(resets.complete).not.toHaveBeenCalled();
    });

    it('answers 404 when the link was used or expired a moment before (the transaction finds nothing)', async () => {
      const { service, resets } = build();
      resets.findOpen.mockResolvedValue(OPEN);
      resets.complete.mockResolvedValue(null);

      await expect(service.complete(TOKEN, 'Correct-Horse-9', CONTEXT)).rejects.toMatchObject({ status: 404, response: { code: 'PASSWORD_RESET_INVALID' } });
    });

    it('answers 404 for an unknown link before hashing anything', async () => {
      const { service, resets } = build();
      resets.findOpen.mockResolvedValue(null);

      await expect(service.complete(TOKEN, 'Correct-Horse-9', CONTEXT)).rejects.toMatchObject({ response: { code: 'PASSWORD_RESET_INVALID' } });
      expect(resets.complete).not.toHaveBeenCalled();
    });
  });

  it('purges old tokens through the repository', async () => {
    const { service, resets } = build();
    resets.purge.mockResolvedValue(5);

    await expect(service.purge()).resolves.toBe(5);
  });
});
