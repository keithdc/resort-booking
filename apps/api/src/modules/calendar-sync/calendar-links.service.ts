/**
 * @file apps/api/src/modules/calendar-sync/calendar-links.service.ts
 * @feature calendar-sync
 * @dependencies CalendarLinksRepository, CalendarSyncService, CalendarSecret, AuditService
 * What staff do with a stay's calendar sync: see the links, add one (tested before it is saved), check now, remove, and
 * look after the private address of our own calendar. Admins change things; employees only look. Every change writes its
 * audit row in the same transaction (names and counts only, never an address).
 */

import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  AddCalendarLinkRequest,
  CalendarCheckResult,
  StayCalendarLink,
  StayCalendarSync,
} from '@resort-booking/shared-types';
import { AuditService } from '../../shared/audit/audit.service';
import { isPgUniqueViolation } from '../inventory/inventory.rules';
import { CalendarFetcher } from './calendar-fetcher';
import { CalendarLinksRepository } from './calendar-links.repository';
import { CalendarSecret } from './calendar-secret';
import type { CalendarLinkRow, SyncResult } from './calendar-sync.types';
import { CalendarSyncService, failureMessage } from './calendar-sync.service';
import { CalendarParseError } from './ical-parser';
import { CalendarFetchError } from './safe-fetch';

/** Links one stay may have (one per site is plenty; the cap stops a mistake from filling the job's day). */
export const MAX_LINKS_PER_STAY = 5;
/** A link can be checked by hand at most this often, so "Check now" cannot be used to hammer another site. */
export const CHECK_COOLDOWN_SECONDS = 20;
const LABEL_MAX = 60;
const CONTROL = /[\u0000-\u001f\u007f]/;

interface StaffRef {
  id: string;
  organizationId: string;
}

/** "www.airbnb.com · …a1b2": enough to recognise a link, nothing that opens it. */
export function maskUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const tail = `${parsed.pathname}${parsed.search}`.replace(/[^A-Za-z0-9]/g, '').slice(-4);
    return tail === '' ? parsed.hostname : `${parsed.hostname} · …${tail}`;
  } catch {
    return 'unreadable link';
  }
}

@Injectable()
export class CalendarLinksService {
  private readonly publicBase: string | null;

  public constructor(
    private readonly links: CalendarLinksRepository,
    private readonly sync: CalendarSyncService,
    private readonly secret: CalendarSecret,
    private readonly fetcher: CalendarFetcher,
    private readonly audit: AuditService,
    config: ConfigService,
  ) {
    const base = (config.get<string>('API_PUBLIC_URL') ?? '').trim().replace(/\/+$/, '');
    this.publicBase = /^https?:\/\/[^\s/]+/.test(base) ? base : null;
  }

  /** The stay's links with their health, and (for an admin) the address of our own calendar. 404 for a stay of another workspace. */
  public async overview(staff: StaffRef & { role: 'admin' | 'employee' }, houseId: string): Promise<StayCalendarSync> {
    const house = await this.requireHouse(staff, houseId);
    const rows = await this.links.listForHouse(staff.organizationId, house.id);
    return {
      houseId: house.id,
      links: rows.map((row) => this.present(row)),
      exportFeed: staff.role === 'admin' ? await this.exportFeed(staff, house.id) : null,
    };
  }

  /**
   * Adds a link. The address is validated and the calendar is read ONCE before anything is saved: a wrong link, a private
   * address or a web page is refused with a plain sentence and nothing is stored. Then the link is saved (encrypted) and
   * the stay's calendar is brought in line with it.
   */
  public async add(staff: StaffRef, houseId: string, input: AddCalendarLinkRequest): Promise<{ link: StayCalendarLink; check: CalendarCheckResult }> {
    const house = await this.requireHouse(staff, houseId);
    const label = input.label.trim();
    if (label === '' || label.length > LABEL_MAX || CONTROL.test(label)) {
      throw new BadRequestException({ message: `Give the link a short name (up to ${String(LABEL_MAX)} characters), for example Airbnb.`, code: 'CALENDAR_LABEL_INVALID' });
    }
    const url = input.url.trim();
    try {
      this.fetcher.check(url);
    } catch (error: unknown) {
      throw this.invalid(error);
    }
    if ((await this.links.countForHouse(staff.organizationId, house.id)) >= MAX_LINKS_PER_STAY) {
      throw new ConflictException({ message: `A stay can have up to ${String(MAX_LINKS_PER_STAY)} calendar links. Remove one first.`, code: 'CALENDAR_TOO_MANY_LINKS' });
    }
    // A read before saving: refuse junk instead of storing it.
    try {
      await this.sync.read(url, house.timezone);
    } catch (error: unknown) {
      throw this.invalid(error);
    }
    let id: string;
    try {
      id = await this.links.insert(
        {
          organizationId: staff.organizationId,
          propertyId: house.propertyId,
          houseId: house.id,
          label,
          source: input.source,
          urlEncrypted: this.secret.encryptLink(url, house.id),
          urlHash: this.secret.linkHash(url, house.id),
          createdByStaffId: staff.id,
        },
        (client, linkId) =>
          this.audit.recordInTransaction(client, { organizationId: staff.organizationId, staffUserId: staff.id }, 'calendar.link_added', {
            targetType: 'calendar_link',
            targetId: linkId,
            metadata: { source: input.source, stayId: house.id },
          }),
      );
    } catch (error: unknown) {
      if (isPgUniqueViolation(error)) {
        throw new ConflictException({ message: 'That calendar is already added for this stay.', code: 'CALENDAR_LINK_EXISTS' });
      }
      throw error;
    }
    const row = await this.links.findById(staff.organizationId, id);
    if (row === null) {
      throw new NotFoundException({ message: 'Calendar link not found', code: 'CALENDAR_LINK_NOT_FOUND' });
    }
    const result = await this.sync.syncLink(row);
    const fresh = (await this.links.findById(staff.organizationId, id)) ?? row;
    return { link: this.present(fresh), check: this.checkResult(result) };
  }

  /** Reads a link once now. Admin only; at most every few seconds per link. */
  public async check(staff: StaffRef, linkId: string): Promise<{ link: StayCalendarLink; check: CalendarCheckResult }> {
    const row = await this.requireLink(staff, linkId);
    if (!row.enabled) {
      throw new ConflictException({ message: 'This calendar is paused. Resume it first, then check it.', code: 'CALENDAR_LINK_PAUSED' });
    }
    if (!(await this.links.claimCheck(staff.organizationId, linkId, CHECK_COOLDOWN_SECONDS))) {
      throw new HttpException({ message: 'This calendar was read a moment ago. Wait a few seconds and try again.', code: 'CALENDAR_CHECK_TOO_SOON' }, HttpStatus.TOO_MANY_REQUESTS);
    }
    const result = await this.sync.syncLink(row, (client, outcome) =>
      this.audit.recordInTransaction(client, { organizationId: staff.organizationId, staffUserId: staff.id }, 'calendar.link_checked', {
        targetType: 'calendar_link',
        targetId: linkId,
        metadata: { source: row.source, added: outcome.added, moved: outcome.moved, released: outcome.released, conflicts: outcome.conflicts.length },
      }),
    );
    if (!result.ok) {
      // The read failed, so nothing was changed in the calendar: the attempt is logged on its own (best effort).
      await this.audit.recordBy({ organizationId: staff.organizationId, staffUserId: staff.id, ip: undefined, requestId: undefined }, 'calendar.link_checked', {
        targetType: 'calendar_link',
        targetId: linkId,
        metadata: { source: row.source, ok: false },
      });
    }
    const fresh = (await this.links.findById(staff.organizationId, linkId)) ?? row;
    return { link: this.present(fresh), check: this.checkResult(result) };
  }

  /**
   * Pauses a link: it is no longer read and its nights are free again at once. Resuming reads it right away. Neither
   * removes the address. Admin only; 404 for a link of another workspace.
   */
  public async setPaused(staff: StaffRef, linkId: string, paused: boolean): Promise<{ link: StayCalendarLink; check: CalendarCheckResult | null }> {
    const row = await this.requireLink(staff, linkId);
    if (row.enabled === !paused) {
      // Already in that state: nothing to change, nothing to audit.
      return { link: this.present(row), check: null };
    }
    const changed = await this.links.setEnabled(staff.organizationId, linkId, !paused, (client, link) =>
      this.audit.recordInTransaction(client, { organizationId: staff.organizationId, staffUserId: staff.id }, paused ? 'calendar.link_paused' : 'calendar.link_resumed', {
        targetType: 'calendar_link',
        targetId: linkId,
        metadata: { source: link.source, stayId: link.houseId, released: link.released },
      }),
    );
    if (!changed) {
      throw new NotFoundException({ message: 'Calendar link not found', code: 'CALENDAR_LINK_NOT_FOUND' });
    }
    const fresh = (await this.links.findById(staff.organizationId, linkId)) ?? row;
    if (paused) {
      return { link: this.present(fresh), check: null };
    }
    // Resuming reads the calendar once straight away, so the nights are blocked again without waiting for the next pass.
    const result = await this.sync.syncLink(fresh);
    const after = (await this.links.findById(staff.organizationId, linkId)) ?? fresh;
    return { link: this.present(after), check: this.checkResult(result) };
  }

  /** Removes a link; its nights are free again. 404 for a link of another workspace. */
  public async remove(staff: StaffRef, linkId: string): Promise<void> {
    const removed = await this.links.remove(staff.organizationId, linkId, (client, link) =>
      this.audit.recordInTransaction(client, { organizationId: staff.organizationId, staffUserId: staff.id }, 'calendar.link_removed', {
        targetType: 'calendar_link',
        targetId: linkId,
        metadata: { source: link.source, stayId: link.houseId, released: link.released },
      }),
    );
    if (!removed) {
      throw new NotFoundException({ message: 'Calendar link not found', code: 'CALENDAR_LINK_NOT_FOUND' });
    }
  }

  /** The private address of this stay's own calendar. */
  public async exportFeed(staff: StaffRef, houseId: string): Promise<{ url: string | null; path: string }> {
    const version = await this.links.feedVersion(staff.organizationId, houseId);
    if (version === null) {
      throw new NotFoundException({ message: 'Stay not found', code: 'HOUSE_NOT_FOUND' });
    }
    return this.feedAddress(houseId, version);
  }

  /** Makes a new private address: the old one stops working at once. */
  public async renewExportFeed(staff: StaffRef, houseId: string): Promise<{ url: string | null; path: string }> {
    await this.requireHouse(staff, houseId);
    const version = await this.links.bumpFeedVersion(staff.organizationId, houseId, (client, next) =>
      this.audit.recordInTransaction(client, { organizationId: staff.organizationId, staffUserId: staff.id }, 'calendar.export_link_renewed', {
        targetType: 'house',
        targetId: houseId,
        metadata: { version: next },
      }),
    );
    if (version === null) {
      throw new NotFoundException({ message: 'Stay not found', code: 'HOUSE_NOT_FOUND' });
    }
    return this.feedAddress(houseId, version);
  }

  // --- Internals ---

  private feedAddress(houseId: string, version: number): { url: string | null; path: string } {
    const path = `/calendar/${this.secret.feedToken(houseId, version)}.ics`;
    return { url: this.publicBase === null ? null : `${this.publicBase}${path}`, path };
  }

  private async requireHouse(staff: StaffRef, houseId: string): Promise<{ id: string; propertyId: string; name: string; timezone: string }> {
    const house = await this.links.findHouse(staff.organizationId, houseId);
    if (house === null) {
      throw new NotFoundException({ message: 'Stay not found', code: 'HOUSE_NOT_FOUND' });
    }
    return house;
  }

  private async requireLink(staff: StaffRef, linkId: string): Promise<CalendarLinkRow> {
    const row = await this.links.findById(staff.organizationId, linkId);
    if (row === null) {
      throw new NotFoundException({ message: 'Calendar link not found', code: 'CALENDAR_LINK_NOT_FOUND' });
    }
    return row;
  }

  private invalid(error: unknown): BadRequestException {
    const known = error instanceof CalendarFetchError || error instanceof CalendarParseError;
    return new BadRequestException({ message: failureMessage(error), code: known ? 'CALENDAR_LINK_INVALID' : 'CALENDAR_LINK_UNREADABLE' });
  }

  private checkResult(result: SyncResult): CalendarCheckResult {
    return { ok: result.ok, ranges: result.ranges, added: result.added, moved: result.moved, released: result.released, conflicts: result.conflicts, message: result.message };
  }

  private present(row: CalendarLinkRow): StayCalendarLink {
    let maskedUrl: string;
    try {
      maskedUrl = maskUrl(this.secret.decryptLink(row.urlEncrypted, row.houseId));
    } catch {
      maskedUrl = 'unreadable link: remove it and add it again';
    }
    const status = !row.enabled ? 'paused' : row.lastStatus === null ? 'never' : row.lastStatus === 'ok' ? 'ok' : 'problem';
    return {
      id: row.id,
      houseId: row.houseId,
      label: row.label,
      source: row.source,
      maskedUrl,
      enabled: row.enabled,
      status,
      lastSyncedAt: row.lastSyncedAt === null ? null : row.lastSyncedAt.toISOString(),
      lastAttemptAt: row.lastAttemptAt === null ? null : row.lastAttemptAt.toISOString(),
      lastError: row.lastError,
      rangeCount: row.lastRangeCount,
      clashes: row.lastConflicts,
      consecutiveFailures: row.consecutiveFailures,
    };
  }
}
