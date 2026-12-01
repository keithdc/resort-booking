/**
 * @file apps/api/src/modules/identity/password-reset.service.ts
 * @feature identity
 * @dependencies PasswordResetRepository, PasswordResetLimiter, IdentityService, LoginLimiter, MailService, AuditService
 * "Forgot your password?" for every staff account (docs/12, docs/13 round 10).
 */

import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PasswordResetDone, PasswordResetPreview, PasswordResetRequested } from '@resort-booking/shared-types';
import { AuditService } from '../../shared/audit/audit.service';
import { readIntEnv } from '../../shared/config/environment';
import { parseAdminAppUrl } from '../../shared/mail/mail.config';
import { MailService } from '../../shared/mail/mail.service';
import { createSessionToken, hashPassword, hashSessionToken } from './identity.password';
import { IdentityRepository } from './identity.repository';
import { IdentityService } from './identity.service';
import { LoginLimiter } from './login-limiter';
import { passwordResetLink, renderPasswordResetMail } from './password-reset-mail';
import { PasswordResetLimiter } from './password-reset-limiter';
import { PasswordResetRepository } from './password-reset.repository';

export const DEFAULT_RESET_MINUTES = 60;
/**
 * Every answer to "send me a link" takes at least this long, whether or not the address has an account, so the time it
 * takes tells a caller nothing. The email itself is sent after the answer, so the mail provider's speed never shows.
 */
export const REQUEST_MIN_MILLISECONDS = 350;

export interface ResetContext {
  ip: string | undefined;
  requestId: string | undefined;
}

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger('PasswordReset');
  private readonly ttlMinutes: number;
  private readonly adminAppUrl: string | null;
  /** The email jobs started by `request`, so a test (or a shutdown) can wait for them. Each removes itself when done. */
  private readonly pendingMail = new Set<Promise<void>>();

  public constructor(
    private readonly resets: PasswordResetRepository,
    private readonly identityRepository: IdentityRepository,
    private readonly identity: IdentityService,
    private readonly limiter: PasswordResetLimiter,
    private readonly loginLimiter: LoginLimiter,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    config: ConfigService,
  ) {
    this.ttlMinutes = readIntEnv({ v: config.get<string>('PASSWORD_RESET_TTL_MINUTES') }, 'v', DEFAULT_RESET_MINUTES, 5, 1440);
    this.adminAppUrl = parseAdminAppUrl(config.get<string>('ADMIN_APP_URL'));
  }

  /**
   * Asks for a reset link. ALWAYS answers the same: an unknown address, a switched-off account, a limited address and a
   * mail failure look exactly like success (docs/13 round 10: no account enumeration). Only a request from a network that
   * asks too often answers 429, which says nothing about any account.
   */
  public async request(email: string, context: ResetContext): Promise<PasswordResetRequested> {
    await this.limiter.checkRequestIp(context.ip);
    const address = email.trim().toLowerCase();
    const started = Date.now();
    try {
      await this.work(address, context);
    } catch (error: unknown) {
      // A database or Redis problem must not change the public answer either.
      // Only the kind of failure is logged: a database message can echo values.
      this.logger.error(`password reset request failed (${error instanceof Error ? error.name : 'unknown'}) req=${context.requestId ?? 'none'}`);
    }
    const wait = REQUEST_MIN_MILLISECONDS - (Date.now() - started);
    if (wait > 0) {
      await new Promise<void>((resolve): void => {
        setTimeout(resolve, wait);
      });
    }
    return { requested: true };
  }

  /** Waits for the emails started by `request` to finish. For tests and for a clean shutdown. */
  public async settled(): Promise<void> {
    await Promise.all([...this.pendingMail]);
  }

  /** What the reset page may show: the sign-in email. 404 for an unknown, used, replaced or expired link. */
  public async preview(token: string, context: ResetContext): Promise<PasswordResetPreview> {
    await this.limiter.checkUse(context.ip);
    const open = await this.resets.findOpen(hashSessionToken(token));
    if (open === null) {
      throw this.invalid();
    }
    return { email: open.email };
  }

  /**
   * Uses the link: checks the new password against the same rule as everywhere, stores it, ends every session of the
   * account and writes the audit row in the same transaction. Two-step verification is NOT touched: the next sign-in still
   * asks for the code. Nobody is signed in by this call.
   */
  public async complete(token: string, password: string, context: ResetContext): Promise<PasswordResetDone> {
    await this.limiter.checkUse(context.ip);
    const tokenHash = hashSessionToken(token);
    const open = await this.resets.findOpen(tokenHash);
    if (open === null) {
      throw this.invalid();
    }
    this.identity.assertPasswordAcceptable(password, open.email);
    const passwordHash = await hashPassword(password);
    const done = await this.resets.complete(tokenHash, passwordHash, (client, who, sessionsEnded) =>
      this.audit.recordInTransaction(client, { organizationId: who.organizationId, staffUserId: who.staffUserId }, 'auth.password_reset_completed', {
        targetType: 'staff',
        targetId: who.staffUserId,
        metadata: { sessionsEnded },
      }),
    );
    if (done === null) {
      throw this.invalid();
    }
    // A reset also lifts a sign-in lock from failed attempts: the person has proven they own the address.
    await this.loginLimiter.recordSuccess(done.email.toLowerCase()).catch((): void => undefined);
    this.logger.log(`password.reset staff=${done.staffUserId} req=${context.requestId ?? 'none'}`);
    return { reset: true };
  }

  /** Deletes old tokens (hourly sweeper). */
  public purge(): Promise<number> {
    return this.resets.purge();
  }

  /** The real work of a request. Resolves quietly for an address that gets no email. */
  private async work(address: string, context: ResetContext): Promise<void> {
    // The per-address limit never changes the answer: over the limit (or Redis down) simply means no email.
    const allowed = await this.limiter.allowEmail(address);
    const staff = await this.identityRepository.findStaffByEmail(address);
    if (!allowed || staff === null || !staff.active) {
      return;
    }
    const token = createSessionToken();
    const expiresAt = new Date(Date.now() + this.ttlMinutes * 60_000);
    await this.resets.issue(
      staff.id,
      hashSessionToken(token),
      expiresAt,
      context.ip === undefined ? null : this.audit.hashIp(context.ip),
      (client) =>
        this.audit.recordInTransaction(client, { organizationId: staff.organizationId, staffUserId: staff.id }, 'auth.password_reset_requested', {
          targetType: 'staff',
          targetId: staff.id,
          metadata: {},
        }),
    );
    if (!this.mail.enabled || this.adminAppUrl === null) {
      // No email system: the person gets nothing. An admin can still hand them a link (Team > Reset access). The warning
      // names no address and carries no link.
      this.logger.warn(`password reset requested for staff=${staff.id} but email is not configured: use Team > Reset access (docs/12) req=${context.requestId ?? 'none'}`);
      return;
    }
    const rendered = renderPasswordResetMail({ link: passwordResetLink(this.adminAppUrl, token), expiresAt });
    const job = this.sendMail(staff.email, rendered, context.requestId).finally((): void => {
      this.pendingMail.delete(job);
    });
    this.pendingMail.add(job);
  }

  /** Sends after the answer. Never throws; a failure is one log line with no address and no link. */
  private async sendMail(to: string, rendered: { subject: string; html: string; text: string }, requestId: string | undefined): Promise<void> {
    try {
      const result = await this.mail.send({ to, ...rendered, requestId });
      if (result.status === 'failed') {
        this.logger.warn(`password reset email failed (${result.errorClass}) req=${requestId ?? 'none'}`);
      }
    } catch {
      this.logger.warn(`password reset email failed unexpectedly req=${requestId ?? 'none'}`);
    }
  }

  private invalid(): NotFoundException {
    return new NotFoundException({ message: 'This link is not valid any more. Ask for a new one.', code: 'PASSWORD_RESET_INVALID' });
  }
}
