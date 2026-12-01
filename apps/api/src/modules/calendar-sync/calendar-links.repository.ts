/**
 * @file apps/api/src/modules/calendar-sync/calendar-links.repository.ts
 * @feature calendar-sync
 * @dependencies DatabaseService
 * Import links of stays, and the calendar blocks they create. Every read and write names the organization, so a link of
 * another workspace is never touched. An imported block is only ever inserted, moved or released here (UPDATE): this code
 * never deletes a booking and never touches a row that is not its own link's.
 */

import { Injectable } from '@nestjs/common';
import type { CalendarImportSource } from '@resort-booking/shared-types';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../shared/database/database.service';
import type { CalendarLinkRow, ReconcileOutcome } from './calendar-sync.types';
import type { BusyRange } from './ical-parser';

interface LinkDbRow {
  id: string;
  organization_id: string;
  property_id: string;
  house_id: string;
  house_name: string;
  timezone: string;
  label: string;
  source: CalendarImportSource;
  url_encrypted: string;
  enabled: boolean;
  created_at: Date;
  last_attempt_at: Date | null;
  last_synced_at: Date | null;
  last_status: 'ok' | 'error' | null;
  last_error: string | null;
  last_range_count: number;
  last_conflict_count: number;
  last_conflicts: unknown;
  consecutive_failures: number;
}

const LINK_SELECT = `
  SELECT l.id, l.organization_id, l.property_id, l.house_id, h.name AS house_name, p.timezone,
    l.label, l.source, l.url_encrypted, l.enabled, l.created_at, l.last_attempt_at, l.last_synced_at, l.last_status,
    l.last_error, l.last_range_count, l.last_conflict_count, l.last_conflicts, l.consecutive_failures
  FROM stay_calendar_links l
  INNER JOIN houses h ON h.id = l.house_id AND h.organization_id = l.organization_id
  INNER JOIN properties p ON p.id = l.property_id AND p.organization_id = l.organization_id
`;

/** The most clashes remembered per link (the rest only count). */
const MAX_REMEMBERED_CLASHES = 10;

function clashesOf(value: unknown): { start: string; end: string }[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((item): { start: string; end: string }[] => {
    if (typeof item === 'object' && item !== null && 'start' in item && 'end' in item) {
      const { start, end } = item as { start: unknown; end: unknown };
      return typeof start === 'string' && typeof end === 'string' ? [{ start, end }] : [];
    }
    return [];
  });
}

function mapLink(row: LinkDbRow): CalendarLinkRow {
  return {
    id: row.id,
    organizationId: row.organization_id,
    propertyId: row.property_id,
    houseId: row.house_id,
    houseName: row.house_name,
    timezone: row.timezone,
    label: row.label,
    source: row.source,
    urlEncrypted: row.url_encrypted,
    enabled: row.enabled,
    createdAt: row.created_at,
    lastAttemptAt: row.last_attempt_at,
    lastSyncedAt: row.last_synced_at,
    lastStatus: row.last_status,
    lastError: row.last_error,
    lastRangeCount: row.last_range_count,
    lastConflictCount: row.last_conflict_count,
    lastConflicts: clashesOf(row.last_conflicts),
    consecutiveFailures: row.consecutive_failures,
  };
}

/** 23P01: the exclusion constraint that keeps two active blocks off the same night of a stay. */
export function isOverlapViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: unknown }).code === '23P01';
}

export interface NewLink {
  organizationId: string;
  propertyId: string;
  houseId: string;
  label: string;
  source: CalendarImportSource;
  urlEncrypted: string;
  urlHash: string;
  createdByStaffId: string;
}

export interface LinkResult {
  ok: boolean;
  error: string | null;
  ranges: number;
  conflicts: { start: string; end: string }[];
  conflictCount: number;
}

interface BlockRow {
  id: string;
  external_uid: string | null;
  check_in: string;
  check_out: string;
  status: string;
}

@Injectable()
export class CalendarLinksRepository {
  public constructor(private readonly database: DatabaseService) {}

  /** The stay, its property and the property's time zone when the stay belongs to this organization, else null. */
  public async findHouse(organizationId: string, houseId: string): Promise<{ id: string; propertyId: string; name: string; timezone: string } | null> {
    const result = await this.database.query<{ id: string; property_id: string; name: string; timezone: string }>(
      `
      SELECT h.id, h.property_id, h.name, p.timezone
      FROM houses h
      INNER JOIN properties p ON p.id = h.property_id AND p.organization_id = h.organization_id
      WHERE h.id = $1::uuid AND h.organization_id = $2::uuid
      `,
      [houseId, organizationId],
    );
    const row = result.rows[0];
    return row === undefined ? null : { id: row.id, propertyId: row.property_id, name: row.name, timezone: row.timezone };
  }

  /** The links of one stay of this organization, oldest first. */
  public async listForHouse(organizationId: string, houseId: string): Promise<CalendarLinkRow[]> {
    const result = await this.database.query<LinkDbRow>(
      `${LINK_SELECT} WHERE l.organization_id = $1::uuid AND l.house_id = $2::uuid ORDER BY l.created_at ASC, l.id ASC`,
      [organizationId, houseId],
    );
    return result.rows.map(mapLink);
  }

  /** One link of this organization, or null. */
  public async findById(organizationId: string, id: string): Promise<CalendarLinkRow | null> {
    const result = await this.database.query<LinkDbRow>(`${LINK_SELECT} WHERE l.id = $1::uuid AND l.organization_id = $2::uuid`, [id, organizationId]);
    const row = result.rows[0];
    return row === undefined ? null : mapLink(row);
  }

  /** How many links a stay has (the number is capped so a mistake cannot create thousands). */
  public async countForHouse(organizationId: string, houseId: string): Promise<number> {
    const result = await this.database.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM stay_calendar_links WHERE organization_id = $1::uuid AND house_id = $2::uuid',
      [organizationId, houseId],
    );
    return result.rows[0]?.n ?? 0;
  }

  /**
   * Saves a link (the same address twice for one stay is a unique violation). `audit` runs on the same transaction, so the
   * link and its audit row are saved together.
   */
  public async insert(input: NewLink, audit: (client: PoolClient, id: string) => Promise<void>): Promise<string> {
    return this.database.withTransaction(async (client): Promise<string> => {
      const result = await client.query<{ id: string }>(
        `
        INSERT INTO stay_calendar_links (organization_id, property_id, house_id, label, source, url_encrypted, url_hash, created_by_staff_id)
        SELECT h.organization_id, h.property_id, h.id, $4, $5, $6, $7, $8
        FROM houses h
        WHERE h.id = $3::uuid AND h.organization_id = $1::uuid AND h.property_id = $2::uuid
        RETURNING id
        `,
        [input.organizationId, input.propertyId, input.houseId, input.label, input.source, input.urlEncrypted, input.urlHash, input.createdByStaffId],
      );
      const id = result.rows[0]?.id;
      if (id === undefined) {
        throw new Error('The stay does not belong to this organization');
      }
      await audit(client, id);
      return id;
    });
  }

  /**
   * Removes a link and gives its nights back: its blocks are released (updated, not deleted), then the link row goes. The
   * audit row is written in the same transaction. Null when the link is not in this organization.
   */
  public async remove(
    organizationId: string,
    id: string,
    audit: (client: PoolClient, removed: { houseId: string; label: string; source: CalendarImportSource; released: number }) => Promise<void>,
  ): Promise<boolean> {
    return this.database.withTransaction(async (client): Promise<boolean> => {
      const found = await client.query<{ id: string; house_id: string; label: string; source: CalendarImportSource }>(
        'SELECT id, house_id, label, source FROM stay_calendar_links WHERE id = $1::uuid AND organization_id = $2::uuid FOR UPDATE',
        [id, organizationId],
      );
      const link = found.rows[0];
      if (link === undefined) {
        return false;
      }
      const released = await client.query(
        `UPDATE inventory_blocks SET status = 'released' WHERE calendar_link_id = $1::uuid AND organization_id = $2::uuid AND status = 'active'`,
        [id, organizationId],
      );
      await client.query('DELETE FROM stay_calendar_links WHERE id = $1::uuid AND organization_id = $2::uuid', [id, organizationId]);
      await audit(client, { houseId: link.house_id, label: link.label, source: link.source, released: released.rowCount ?? 0 });
      return true;
    });
  }

  /**
   * Pauses or resumes a link. Pausing releases the link's nights straight away (safer for availability: nothing stays
   * blocked by a calendar that is no longer being read, at the price that a booking can then be made on those nights) and
   * forgets its clashes; resuming makes it due at once, so the next pass reads it. The audit row is written in the same
   * transaction. Null when the link is not in this organization.
   */
  public async setEnabled(
    organizationId: string,
    id: string,
    enabled: boolean,
    audit: (client: PoolClient, changed: { houseId: string; label: string; source: CalendarImportSource; released: number }) => Promise<void>,
  ): Promise<boolean> {
    return this.database.withTransaction(async (client): Promise<boolean> => {
      const found = await client.query<{ id: string; house_id: string; label: string; source: CalendarImportSource }>(
        'SELECT id, house_id, label, source FROM stay_calendar_links WHERE id = $1::uuid AND organization_id = $2::uuid FOR UPDATE',
        [id, organizationId],
      );
      const link = found.rows[0];
      if (link === undefined) {
        return false;
      }
      let released = 0;
      if (enabled) {
        await client.query(
          `UPDATE stay_calendar_links SET enabled = true, last_attempt_at = NULL WHERE id = $1::uuid AND organization_id = $2::uuid`,
          [id, organizationId],
        );
      } else {
        const result = await client.query(
          `UPDATE inventory_blocks SET status = 'released' WHERE calendar_link_id = $1::uuid AND organization_id = $2::uuid AND status = 'active'`,
          [id, organizationId],
        );
        released = result.rowCount ?? 0;
        await client.query(
          `UPDATE stay_calendar_links SET enabled = false, last_conflict_count = 0, last_conflicts = '[]'::jsonb WHERE id = $1::uuid AND organization_id = $2::uuid`,
          [id, organizationId],
        );
      }
      await audit(client, { houseId: link.house_id, label: link.label, source: link.source, released });
      return true;
    });
  }

  /**
   * Links that are due to be read: never read, or last tried longer ago than the interval (longer after repeated failures,
   * so a broken link is not hammered) plus a small delay of its own that spreads the links out. Oldest attempt first.
   */
  public async listDue(intervalMinutes: number, limit: number): Promise<CalendarLinkRow[]> {
    const result = await this.database.query<LinkDbRow>(
      `
      ${LINK_SELECT}
      WHERE l.enabled
        AND (
          l.last_attempt_at IS NULL
          OR l.last_attempt_at <= now() - make_interval(
            secs => ($1::int * 60 * CASE WHEN l.consecutive_failures >= 5 THEN 4 ELSE 1 END) + (abs(hashtext(l.id::text)) % 120)
          )
        )
      ORDER BY l.last_attempt_at ASC NULLS FIRST, l.id ASC
      LIMIT $2::int
      `,
      [intervalMinutes, limit],
    );
    return result.rows.map(mapLink);
  }

  /** Writes how the read went. A success clears the failure count; a failure adds one. */
  public async recordResult(id: string, result: LinkResult): Promise<void> {
    await this.database.query(
      `
      UPDATE stay_calendar_links
      SET last_attempt_at = now(),
          last_synced_at = CASE WHEN $2::boolean THEN now() ELSE last_synced_at END,
          last_status = CASE WHEN $2::boolean THEN 'ok' ELSE 'error' END,
          last_error = $3,
          last_range_count = CASE WHEN $2::boolean THEN $4::int ELSE last_range_count END,
          last_conflict_count = CASE WHEN $2::boolean THEN $5::int ELSE last_conflict_count END,
          last_conflicts = CASE WHEN $2::boolean THEN $6::jsonb ELSE last_conflicts END,
          consecutive_failures = CASE WHEN $2::boolean THEN 0 ELSE consecutive_failures + 1 END
      WHERE id = $1::uuid
      `,
      [id, result.ok, result.error, result.ranges, result.conflictCount, JSON.stringify(result.conflicts.slice(0, MAX_REMEMBERED_CLASHES))],
    );
  }

  /** Marks that a read was tried now (a manual check shares the same cooldown as the schedule). Null when it was tried a moment ago. */
  public async claimCheck(organizationId: string, id: string, cooldownSeconds: number): Promise<boolean> {
    const result = await this.database.query(
      `
      UPDATE stay_calendar_links SET last_attempt_at = now()
      WHERE id = $1::uuid AND organization_id = $2::uuid
        AND (last_attempt_at IS NULL OR last_attempt_at <= now() - make_interval(secs => $3::int))
      `,
      [id, organizationId, cooldownSeconds],
    );
    return (result.rowCount ?? 0) > 0;
  }

  /**
   * Makes the stay's blocks for this link match the feed, in ONE transaction:
   *   - a busy range new to us becomes a block; one already there is kept; one whose dates moved is moved;
   *   - a block whose range is gone from the feed is released;
   *   - a range that overlaps a real booking or a guest in checkout is NOT blocked (the booking wins) and is reported;
   *   - a range that overlaps another imported block or a manual block is already busy: nothing to add.
   * Each range is its own savepoint, so one clash never fails the rest of the feed.
   */
  public async reconcile(
    link: CalendarLinkRow,
    ranges: readonly BusyRange[],
    afterwards?: (client: PoolClient, outcome: ReconcileOutcome) => Promise<void>,
  ): Promise<ReconcileOutcome> {
    return this.database.withTransaction(async (client): Promise<ReconcileOutcome> => {
      const existing = await client.query<BlockRow>(
        `
        SELECT id, external_uid, to_char(check_in, 'YYYY-MM-DD') AS check_in, to_char(check_out, 'YYYY-MM-DD') AS check_out, status
        FROM inventory_blocks
        WHERE calendar_link_id = $1::uuid AND organization_id = $2::uuid
        FOR UPDATE
        `,
        [link.id, link.organizationId],
      );
      const byUid = new Map<string, BlockRow>();
      for (const row of existing.rows) {
        if (row.external_uid !== null) {
          byUid.set(row.external_uid, row);
        }
      }
      const outcome: ReconcileOutcome = { blocked: 0, added: 0, moved: 0, released: 0, conflicts: [], alreadyBlocked: 0 };
      const present = new Set<string>();
      let step = 0;

      for (const range of ranges) {
        present.add(range.uid);
        const known = byUid.get(range.uid);
        if (known !== undefined && known.status === 'active' && known.check_in === range.start && known.check_out === range.end) {
          outcome.blocked += 1;
          continue;
        }
        step += 1;
        const savepoint = `calendar_range_${String(step)}`;
        await client.query(`SAVEPOINT ${savepoint}`);
        try {
          if (known === undefined) {
            await client.query(
              `
              INSERT INTO inventory_blocks (organization_id, property_id, house_id, kind, status, check_in, check_out, booking_source, calendar_link_id, external_uid)
              VALUES ($1::uuid, $2::uuid, $3::uuid, 'block', 'active', $4::date, $5::date, $6, $7::uuid, $8)
              `,
              [link.organizationId, link.propertyId, link.houseId, range.start, range.end, link.source, link.id, range.uid],
            );
            outcome.added += 1;
          } else {
            await client.query(
              `UPDATE inventory_blocks SET check_in = $2::date, check_out = $3::date, status = 'active' WHERE id = $1::uuid`,
              [known.id, range.start, range.end],
            );
            outcome.moved += 1;
          }
          await client.query(`RELEASE SAVEPOINT ${savepoint}`);
          outcome.blocked += 1;
        } catch (error: unknown) {
          await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
          await client.query(`RELEASE SAVEPOINT ${savepoint}`);
          if (!isOverlapViolation(error)) {
            throw error;
          }
          // Is it a real booking (or a guest paying right now), or just another block that already holds the nights?
          const real = await client.query(
            `
            SELECT 1 FROM inventory_blocks
            WHERE house_id = $1::uuid AND organization_id = $2::uuid
              AND kind IN ('reservation', 'hold')
              AND status IN ('active', 'confirmed')
              AND (kind <> 'hold' OR expires_at IS NULL OR expires_at > now())
              AND daterange(check_in, check_out, '[)') && daterange($3::date, $4::date, '[)')
            LIMIT 1
            `,
            [link.houseId, link.organizationId, range.start, range.end],
          );
          if ((real.rowCount ?? 0) > 0) {
            outcome.conflicts.push({ start: range.start, end: range.end });
          } else {
            outcome.alreadyBlocked += 1;
          }
          // A range that moved onto a booking (or onto other blocks) no longer holds its old nights: they are free again.
          if (known !== undefined && known.status === 'active') {
            await client.query(`UPDATE inventory_blocks SET status = 'released' WHERE id = $1::uuid`, [known.id]);
            outcome.released += 1;
          }
        }
      }

      // Anything this link blocked that the feed no longer lists is free again.
      for (const row of existing.rows) {
        if (row.status === 'active' && (row.external_uid === null || !present.has(row.external_uid))) {
          await client.query(`UPDATE inventory_blocks SET status = 'released' WHERE id = $1::uuid`, [row.id]);
          outcome.released += 1;
        }
      }
      // An admin's check writes its audit row here, so the change and its record are saved together.
      if (afterwards !== undefined) {
        await afterwards(client, outcome);
      }
      return outcome;
    });
  }

  /** Attention numbers for the home page: links with trouble and ranges that clash with bookings, for one organization. */
  public async attention(organizationId: string, propertyId: string | null): Promise<{ problemLinks: number; clashDates: number }> {
    const result = await this.database.query<{ problem_links: number; clash_dates: number }>(
      `
      SELECT
        count(*) FILTER (WHERE enabled AND consecutive_failures >= 3)::int AS problem_links,
        COALESCE(sum(last_conflict_count) FILTER (WHERE enabled AND last_status = 'ok'), 0)::int AS clash_dates
      FROM stay_calendar_links
      WHERE organization_id = $1::uuid AND ($2::uuid IS NULL OR property_id = $2::uuid)
      `,
      [organizationId, propertyId],
    );
    const row = result.rows[0];
    return { problemLinks: row?.problem_links ?? 0, clashDates: row?.clash_dates ?? 0 };
  }

  // --- The export feed ---

  /** The stay and the version of its feed address, for a stay of this organization. */
  public async feedVersion(organizationId: string, houseId: string): Promise<number | null> {
    const result = await this.database.query<{ calendar_export_version: number }>(
      'SELECT calendar_export_version FROM houses WHERE id = $1::uuid AND organization_id = $2::uuid',
      [houseId, organizationId],
    );
    return result.rows[0]?.calendar_export_version ?? null;
  }

  /** The stay and the version of its feed address, for the public feed (the address names the stay; there is no organization yet). */
  public async feedVersionOfHouse(houseId: string): Promise<number | null> {
    const result = await this.database.query<{ calendar_export_version: number }>(
      'SELECT calendar_export_version FROM houses WHERE id = $1::uuid',
      [houseId],
    );
    return result.rows[0]?.calendar_export_version ?? null;
  }

  /** Raises the version: the old feed address stops working. The audit row is saved in the same transaction. */
  public async bumpFeedVersion(organizationId: string, houseId: string, audit: (client: PoolClient, version: number) => Promise<void>): Promise<number | null> {
    return this.database.withTransaction(async (client): Promise<number | null> => {
      const result = await client.query<{ calendar_export_version: number }>(
        'UPDATE houses SET calendar_export_version = calendar_export_version + 1 WHERE id = $1::uuid AND organization_id = $2::uuid RETURNING calendar_export_version',
        [houseId, organizationId],
      );
      const version = result.rows[0]?.calendar_export_version;
      if (version === undefined) {
        return null;
      }
      await audit(client, version);
      return version;
    });
  }

  /**
   * What the feed lists for one stay: confirmed bookings, guests in checkout (an unexpired hold), and manual blocks that
   * are not imported. Nothing about who. Imported blocks are NOT listed (they would go back to the site that gave them).
   */
  public async feedEntries(houseId: string): Promise<{ id: string; checkIn: string; checkOut: string }[]> {
    const result = await this.database.query<{ id: string; check_in: string; check_out: string }>(
      `
      SELECT id, to_char(check_in, 'YYYY-MM-DD') AS check_in, to_char(check_out, 'YYYY-MM-DD') AS check_out
      FROM inventory_blocks
      WHERE house_id = $1::uuid
        AND check_out >= current_date - 1
        AND check_in <= current_date + 900
        AND (
          (kind = 'reservation' AND status = 'confirmed')
          OR (kind = 'hold' AND status = 'active' AND expires_at > now())
          OR (kind = 'block' AND status = 'active' AND calendar_link_id IS NULL)
        )
      ORDER BY check_in ASC, id ASC
      LIMIT 2000
      `,
      [houseId],
    );
    return result.rows.map((row) => ({ id: row.id, checkIn: row.check_in, checkOut: row.check_out }));
  }
}
