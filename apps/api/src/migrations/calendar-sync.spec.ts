/**
 * @file apps/api/src/migrations/calendar-sync.spec.ts
 * Migration 047 (calendar sync over iCal): additive, replayable, tenant-keyed, the address stored only encrypted.
 * The behaviour against a real database is in calendar-sync.integration.spec.ts (opt-in).
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const raw = readFileSync(join(__dirname, '047_calendar_sync.sql'), 'utf8');
const sql = raw.replace(/^\s*--.*$/gm, '');

describe('047_calendar_sync.sql', () => {
  it('only adds: nothing deleted, truncated, dropped or rewritten', () => {
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b|\bTRUNCATE\b|\bDROP\s+(TABLE|COLUMN)\b|\bUPDATE\s+\w+\s+SET\b/i);
  });

  it('is replayable', () => {
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS stay_calendar_links');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS calendar_link_id');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS external_uid');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS calendar_export_version');
    expect(sql).toContain('DROP CONSTRAINT IF EXISTS inventory_blocks_imported_is_channel_block');
    expect(sql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS inventory_blocks_link_uid_key');
  });

  it('keys a link to its stay, property and organization together, so a link cannot sit under another workspace', () => {
    expect(sql).toContain('FOREIGN KEY (house_id, property_id, organization_id)');
    expect(sql).toContain('REFERENCES houses (id, property_id, organization_id)');
  });

  it('stores the address only encrypted, with a hash that stops the same link twice for a stay, and no plain address column', () => {
    expect(sql).toContain('url_encrypted text NOT NULL');
    expect(sql).toContain('UNIQUE (house_id, url_hash)');
    expect(sql).not.toMatch(/\burl\s+text\b/i);
  });

  it('limits a link to the three other-site sources and ties an imported block to a channel source and kind block', () => {
    expect(sql).toContain("CHECK (source IN ('airbnb', 'booking_com', 'other_site'))");
    expect(sql).toContain("calendar_link_id IS NULL OR (kind = 'block' AND booking_source IN ('airbnb', 'booking_com', 'other_site'))");
  });

  it('keeps one block per feed entry per link, and releasing never needs a delete (the link row may go, its blocks stay released)', () => {
    expect(sql).toContain('ON inventory_blocks (calendar_link_id, external_uid)');
    expect(sql).toContain('REFERENCES stay_calendar_links (id) ON DELETE SET NULL');
  });

  it('starts every stay on export version 1', () => {
    expect(sql).toContain('calendar_export_version integer NOT NULL DEFAULT 1');
  });
});
