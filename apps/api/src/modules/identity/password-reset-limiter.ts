/**
 * @file apps/api/src/modules/identity/password-reset-limiter.ts
 * @feature identity
 * @dependencies RedisService
 */

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { resolveIpHashSalt } from '../../shared/config/environment';
import { fingerprint } from '../../shared/http/client-ip';
import { enforceWindowLimit, limitSettingFromConfig, type LimitSetting } from '../../shared/redis/rate-limit';
import { RedisService } from '../../shared/redis/redis.service';

/** Asking for reset links, per network: a person mistypes a few times, never dozens an hour. */
export const RESET_REQUEST_IP_DEFAULT: LimitSetting = { limit: 10, windowSeconds: 3600 };
/** Reset emails per address: stops the form being used to spam one person. */
export const RESET_REQUEST_EMAIL_DEFAULT: LimitSetting = { limit: 3, windowSeconds: 3600 };
/** Opening or using a link, per network. A real link is used once; a 256-bit token cannot be guessed anyway. */
export const RESET_USE_IP_DEFAULT: LimitSetting = { limit: 30, windowSeconds: 3600 };

/**
 * Abuse limits for the PUBLIC "forgot your password" routes.
 *
 *  - Asking from one network too often answers 429 (that says nothing about any account).
 *  - Too many requests for ONE ADDRESS never change the answer: the caller still gets the same "if that address has an
 *    account" reply and simply no email goes out (`allowEmail` is false). A visible difference would reveal which
 *    addresses have accounts. It FAILS CLOSED and never throws: over the limit, or Redis down, answers false, so an
 *    attacker who knocks Redis over cannot turn the form into an email cannon; the person just waits.
 *  - Opening or using a link is limited per network and, like the other public team routes, is skipped with a warning when
 *    Redis is down (the token cannot be guessed, so the limit is a safety net).
 * Tune with PASSWORD_RESET_IP_LIMIT / _WINDOW_SECONDS, PASSWORD_RESET_EMAIL_*, PASSWORD_RESET_USE_*.
 */
@Injectable()
export class PasswordResetLimiter {
  private readonly logger = new Logger(PasswordResetLimiter.name);
  private readonly requestIp: LimitSetting;
  private readonly requestEmail: LimitSetting;
  private readonly use: LimitSetting;
  private readonly salt: string;

  public constructor(
    private readonly redis: RedisService,
    config: ConfigService,
  ) {
    this.requestIp = limitSettingFromConfig(config, 'PASSWORD_RESET_IP', RESET_REQUEST_IP_DEFAULT);
    this.requestEmail = limitSettingFromConfig(config, 'PASSWORD_RESET_EMAIL', RESET_REQUEST_EMAIL_DEFAULT);
    this.use = limitSettingFromConfig(config, 'PASSWORD_RESET_USE', RESET_USE_IP_DEFAULT);
    this.salt = resolveIpHashSalt(config.get<string>('IP_HASH_SALT'));
  }

  /** 429 when this network asked too often. Skipped (with a warning) when Redis is down: the per-address limit still holds. */
  public async checkRequestIp(ip: string | undefined): Promise<void> {
    await enforceWindowLimit(this.redis, this.logger, {
      keyPrefix: 'ratelimit:pwreset:request:ip:',
      callerId: ip,
      ...this.requestIp,
      code: 'PASSWORD_RESET_RATE_LIMITED',
      message: 'Too many reset requests from this network. Please try again later.',
    });
  }

  /** May a reset email for this address go out now? Never throws; false when over the limit or Redis is down. */
  public async allowEmail(email: string): Promise<boolean> {
    try {
      const hit = await this.redis.hitWindowWithTtl(`ratelimit:pwreset:request:email:${fingerprint(email, this.salt)}`, this.requestEmail.windowSeconds);
      if (hit.count > this.requestEmail.limit) {
        this.logger.warn('Password reset email skipped: limit for this address reached');
        return false;
      }
      return true;
    } catch {
      this.logger.warn('Password reset email skipped: rate limiter unavailable (Redis)');
      return false;
    }
  }

  /** 429 when this network opened or used reset links too often. */
  public async checkUse(ip: string | undefined): Promise<void> {
    await enforceWindowLimit(this.redis, this.logger, {
      keyPrefix: 'ratelimit:pwreset:use:ip:',
      callerId: ip,
      ...this.use,
      code: 'PASSWORD_RESET_RATE_LIMITED',
      message: 'Too many attempts. Please try again later.',
    });
  }
}
