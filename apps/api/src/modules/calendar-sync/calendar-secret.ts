/**
 * @file apps/api/src/modules/calendar-sync/calendar-secret.ts
 * @feature calendar-sync
 * @dependencies node:crypto, ConfigService
 * One server secret (CALENDAR_SECRET_KEY) for two jobs, kept apart by key derivation:
 *   1. AES-256-GCM for the import links at rest (an import link carries a secret token, so it is never stored as text);
 *   2. HMAC for the export feed address, so the address is NOT stored anywhere: it is worked out from the stay and its
 *      version, and "make a new link" raises the version.
 */

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { isProduction } from '../../shared/config/environment';
import { parseTwoFactorKey } from '../identity/two-factor.cipher';

const VERSION = 'v1';
const IV_BYTES = 12;
const DEV_KEY_SEED = 'resort-booking development only calendar key';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SIGNATURE = /^[A-Za-z0-9_-]{43}$/;

/** Thrown when a stored link cannot be read with the current or the previous key (rotated away, changed, or another stay's). */
export class UnreadableCalendarLinkError extends Error {
  public constructor() {
    super('Unreadable calendar link');
    this.name = 'UnreadableCalendarLinkError';
  }
}

function subkey(master: Buffer, label: string): Buffer {
  return Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), `resort-booking calendar ${label}`, 32));
}

/**
 * Outside production a missing key falls back to a fixed development key with a warning; in production a missing or
 * malformed key stops the start (and `validateEnvironment` says so before that). Rotation: put the new key in
 * CALENDAR_SECRET_KEY and the old one in CALENDAR_SECRET_KEY_PREVIOUS: stored import links are read with either and
 * `reencrypt` hands back a fresh copy. Export addresses cannot move to a new key: every export link changes, so each
 * stay's link has to be copied into the other site again.
 */
@Injectable()
export class CalendarSecret {
  private readonly logger = new Logger('CalendarSync');
  private readonly encryptKey: Buffer;
  private readonly previousEncryptKey: Buffer | null;
  private readonly feedKey: Buffer;

  public constructor(config: ConfigService) {
    const raw = config.get<string>('CALENDAR_SECRET_KEY') ?? '';
    const previousRaw = config.get<string>('CALENDAR_SECRET_KEY_PREVIOUS') ?? '';
    let master: Buffer;
    if (raw.trim() === '') {
      if (isProduction(process.env)) {
        throw new Error('CALENDAR_SECRET_KEY is not set (see apps/api/.env.example).');
      }
      this.logger.warn('CALENDAR_SECRET_KEY is not set: using the development key. Never do this on a server.');
      master = createHash('sha256').update(DEV_KEY_SEED).digest();
    } else {
      const parsed = parseTwoFactorKey(raw);
      if (parsed === null) {
        throw new Error('CALENDAR_SECRET_KEY must be 32 random bytes as 64 hex characters or base64.');
      }
      master = parsed;
    }
    this.encryptKey = subkey(master, 'link encryption');
    this.feedKey = subkey(master, 'feed address');
    if (previousRaw.trim() === '') {
      this.previousEncryptKey = null;
      return;
    }
    const previous = parseTwoFactorKey(previousRaw);
    if (previous === null) {
      throw new Error('CALENDAR_SECRET_KEY_PREVIOUS must be 32 random bytes as 64 hex characters or base64.');
    }
    this.previousEncryptKey = subkey(previous, 'link encryption');
  }

  // --- Import links at rest ---

  /** `v1:<iv>:<tag>:<ciphertext>` (base64url parts). The stay's id is authenticated data: a copied row fails on another stay. */
  public encryptLink(url: string, houseId: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.encryptKey, iv);
    cipher.setAAD(Buffer.from(houseId, 'utf8'));
    const body = Buffer.concat([cipher.update(Buffer.from(url, 'utf8')), cipher.final()]);
    return [VERSION, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), body.toString('base64url')].join(':');
  }

  /** Throws UnreadableCalendarLinkError for anything it cannot read. */
  public decryptLink(stored: string, houseId: string): string {
    return this.open(stored, houseId).plain;
  }

  /** A fresh ciphertext (current key) for a link that could only be read with the previous key; null otherwise. */
  public reencryptLink(stored: string, houseId: string): string | null {
    try {
      const { plain, usedPreviousKey } = this.open(stored, houseId);
      return usedPreviousKey ? this.encryptLink(plain, houseId) : null;
    } catch {
      return null;
    }
  }

  /** A short, non-reversible id of a link for logs and the "same link twice" check. Never the address itself. */
  public linkHash(url: string, houseId: string): string {
    return createHmac('sha256', this.feedKey).update(`link:${houseId}:${url}`).digest('hex');
  }

  private open(stored: string, houseId: string): { plain: string; usedPreviousKey: boolean } {
    const parts = stored.split(':');
    if (parts.length !== 4 || parts[0] !== VERSION) {
      throw new UnreadableCalendarLinkError();
    }
    const [, ivText, tagText, bodyText] = parts as [string, string, string, string];
    const attempts: { key: Buffer; previous: boolean }[] = [{ key: this.encryptKey, previous: false }];
    if (this.previousEncryptKey !== null) {
      attempts.push({ key: this.previousEncryptKey, previous: true });
    }
    for (const attempt of attempts) {
      try {
        const decipher = createDecipheriv('aes-256-gcm', attempt.key, Buffer.from(ivText, 'base64url'));
        decipher.setAAD(Buffer.from(houseId, 'utf8'));
        decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
        const plain = Buffer.concat([decipher.update(Buffer.from(bodyText, 'base64url')), decipher.final()]);
        return { plain: plain.toString('utf8'), usedPreviousKey: attempt.previous };
      } catch {
        // Try the next key.
      }
    }
    throw new UnreadableCalendarLinkError();
  }

  // --- The export feed address ---

  /** The file name part of the feed address, without ".ics": `<stay id>.<signature>`. */
  public feedToken(houseId: string, version: number): string {
    return `${houseId}.${this.signature(houseId, version)}`;
  }

  /**
   * The stay a feed address names, or null when it is malformed. This does NOT prove the signature: the caller loads the
   * stay, then calls `isValidFeedToken` with the stay's current version.
   */
  public houseIdOf(token: string): string | null {
    const [houseId, signature, ...rest] = token.split('.');
    if (rest.length > 0 || houseId === undefined || signature === undefined || !UUID.test(houseId) || !SIGNATURE.test(signature)) {
      return null;
    }
    return houseId;
  }

  /** Constant-time comparison of the signature in an address with the one the stay's current version gives. */
  public isValidFeedToken(token: string, houseId: string, version: number): boolean {
    const given = Buffer.from(token.split('.')[1] ?? '', 'utf8');
    const expected = Buffer.from(this.signature(houseId, version), 'utf8');
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  /** A stable, unguessable id for one booking in the feed, so another site can tell entries apart without knowing ours. */
  public feedEntryId(houseId: string, bookingId: string): string {
    return createHmac('sha256', this.feedKey).update(`entry:${houseId}:${bookingId}`).digest('hex').slice(0, 32);
  }

  private signature(houseId: string, version: number): string {
    return createHmac('sha256', this.feedKey).update(`feed:${houseId}:${String(version)}`).digest('base64url');
  }
}
