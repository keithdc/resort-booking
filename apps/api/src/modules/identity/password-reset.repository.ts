/**
 * @file apps/api/src/modules/identity/password-reset.repository.ts
 * @feature identity
 * @dependencies DatabaseService
 * The "forgot your password" tokens (migration 049). Only a hash of the token is ever stored.
 */

import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../shared/database/database.service';

/** The account behind an open reset link. */
export interface OpenReset {
  tokenId: string;
  staffUserId: string;
  organizationId: string;
  email: string;
}

export type ResetAudit = (client: PoolClient) => Promise<void>;

@Injectable()
export class PasswordResetRepository {
  public constructor(private readonly database: DatabaseService) {}

  /**
   * Saves a new reset token for an account, in one transaction with its audit row: every earlier open token of that
   * account is closed first (only the newest link works), then the new one is stored.
   */
  public async issue(
    staffUserId: string,
    tokenHash: string,
    expiresAt: Date,
    ipHash: string | null,
    audit: ResetAudit,
  ): Promise<void> {
    await this.database.withTransaction(async (client): Promise<void> => {
      await client.query('UPDATE password_reset_tokens SET used_at = now() WHERE staff_user_id = $1 AND used_at IS NULL', [staffUserId]);
      await client.query(
        'INSERT INTO password_reset_tokens (staff_user_id, token_hash, expires_at, created_ip_hash) VALUES ($1, $2, $3, $4)',
        [staffUserId, tokenHash, expiresAt.toISOString(), ipHash],
      );
      await audit(client);
    });
  }

  /** The account behind a link that is still open (unused, not expired, account switched on), or null. Changes nothing. */
  public async findOpen(tokenHash: string): Promise<OpenReset | null> {
    const result = await this.database.query<OpenRow>(OPEN_SQL, [tokenHash]);
    const row = result.rows[0];
    return row === undefined ? null : mapOpen(row);
  }

  /**
   * Uses the link: stores the new password hash, closes every open token of the account, ends every session and every
   * unfinished two-step challenge, and writes the audit row, all in one transaction. Two-step verification itself is not
   * touched. Null when the link is no longer open (used or expired a moment ago, or the account was switched off).
   */
  public async complete(tokenHash: string, passwordHash: string, audit: (client: PoolClient, who: OpenReset, sessionsEnded: number) => Promise<void>): Promise<OpenReset | null> {
    return this.database.withTransaction(async (client): Promise<OpenReset | null> => {
      const found = await client.query<OpenRow>(`${OPEN_SQL} FOR UPDATE OF t`, [tokenHash]);
      const row = found.rows[0];
      if (row === undefined) {
        return null;
      }
      const who = mapOpen(row);
      await client.query('UPDATE password_reset_tokens SET used_at = now() WHERE staff_user_id = $1 AND used_at IS NULL', [who.staffUserId]);
      await client.query('UPDATE staff_users SET password_hash = $2 WHERE id = $1', [who.staffUserId, passwordHash]);
      const sessions = await client.query('DELETE FROM staff_sessions WHERE staff_user_id = $1', [who.staffUserId]);
      await client.query('DELETE FROM staff_two_factor_challenges WHERE staff_user_id = $1', [who.staffUserId]);
      await audit(client, who, sessions.rowCount ?? 0);
      return who;
    });
  }

  /** Deletes tokens that expired, or were used or replaced, more than a day ago. Returns how many. */
  public async purge(): Promise<number> {
    const result = await this.database.query(
      "DELETE FROM password_reset_tokens WHERE expires_at < now() - interval '1 day' OR used_at < now() - interval '1 day'",
    );
    return result.rowCount ?? 0;
  }
}

interface OpenRow {
  id: string;
  staff_user_id: string;
  organization_id: string;
  email: string;
}

const OPEN_SQL = `
  SELECT t.id, t.staff_user_id, u.organization_id, u.email
  FROM password_reset_tokens t
  INNER JOIN staff_users u ON u.id = t.staff_user_id
  WHERE t.token_hash = $1 AND t.used_at IS NULL AND t.expires_at > now() AND u.active
`;

function mapOpen(row: OpenRow): OpenReset {
  return { tokenId: row.id, staffUserId: row.staff_user_id, organizationId: row.organization_id, email: row.email };
}
