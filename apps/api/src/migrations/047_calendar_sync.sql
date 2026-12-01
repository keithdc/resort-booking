-- 047: calendar sync with Airbnb and other sites over iCal (docs/04, docs/13 section 15, docs/17 1.3a).
--
-- The client may keep Airbnb next to the direct site, so both channels share one calendar. Two directions:
--
--   IN   a stay can have import links (the private calendar link a site such as Airbnb gives a host). A scheduled job
--        reads each link and keeps one calendar block per busy range (kind 'block', no guest data, the link's source).
--        A range that disappears from the feed is released. A real booking is never touched.
--   OUT  each stay has a private feed of its own bookings, holds and manual blocks for the other site to read. The feed
--        address is derived from a server secret and a per-stay version (no secret is stored here); 'make a new link'
--        raises the version and the old address stops working.
--
-- stay_calendar_links    one import link of one stay. The address is stored ENCRYPTED (it carries a secret token), next to
--                        a hash that stops the same link being added twice. Health fields say how the last read went.
--                        The readonly role cannot read this table (it only reads the reporting views and a few base tables).
-- inventory_blocks       calendar_link_id and external_uid tie an imported block to the feed entry it came from. An
--                        imported block is always kind 'block' with a channel source (airbnb, booking_com, other_site).
--                        Removing a link releases its blocks (the app only updates them, it never deletes bookings);
--                        deleting the link row leaves the released blocks without a link.
-- houses.calendar_export_version   which generation of the export address is valid (starts at 1).
--
-- Safe on existing data: one new table, two new nullable columns and one defaulted column, nothing rewritten or deleted.
-- Replayable: IF NOT EXISTS, DROP ... IF EXISTS before each constraint.

CREATE TABLE IF NOT EXISTS stay_calendar_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  property_id uuid NOT NULL REFERENCES properties (id),
  house_id uuid NOT NULL REFERENCES houses (id),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 60),
  source text NOT NULL CHECK (source IN ('airbnb', 'booking_com', 'other_site')),
  url_encrypted text NOT NULL,
  url_hash text NOT NULL CHECK (url_hash ~ '^[0-9a-f]{64}$'),
  enabled boolean NOT NULL DEFAULT true,
  created_by_staff_id uuid REFERENCES staff_users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_attempt_at timestamptz,
  last_synced_at timestamptz,
  last_status text CHECK (last_status IS NULL OR last_status IN ('ok', 'error')),
  last_error text CHECK (last_error IS NULL OR length(last_error) <= 200),
  last_range_count integer NOT NULL DEFAULT 0 CHECK (last_range_count >= 0),
  last_conflict_count integer NOT NULL DEFAULT 0 CHECK (last_conflict_count >= 0),
  last_conflicts jsonb NOT NULL DEFAULT '[]'::jsonb,
  consecutive_failures integer NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  CONSTRAINT stay_calendar_links_house_fk FOREIGN KEY (house_id, property_id, organization_id)
    REFERENCES houses (id, property_id, organization_id),
  CONSTRAINT stay_calendar_links_house_url_key UNIQUE (house_id, url_hash)
);

CREATE INDEX IF NOT EXISTS stay_calendar_links_org_idx ON stay_calendar_links (organization_id, house_id);
CREATE INDEX IF NOT EXISTS stay_calendar_links_due_idx ON stay_calendar_links (last_attempt_at NULLS FIRST) WHERE enabled;

ALTER TABLE inventory_blocks ADD COLUMN IF NOT EXISTS calendar_link_id uuid REFERENCES stay_calendar_links (id) ON DELETE SET NULL;
ALTER TABLE inventory_blocks ADD COLUMN IF NOT EXISTS external_uid text;

ALTER TABLE inventory_blocks DROP CONSTRAINT IF EXISTS inventory_blocks_imported_is_channel_block;
ALTER TABLE inventory_blocks
  ADD CONSTRAINT inventory_blocks_imported_is_channel_block
  CHECK (calendar_link_id IS NULL OR (kind = 'block' AND booking_source IN ('airbnb', 'booking_com', 'other_site')));

ALTER TABLE inventory_blocks DROP CONSTRAINT IF EXISTS inventory_blocks_external_uid_length;
ALTER TABLE inventory_blocks
  ADD CONSTRAINT inventory_blocks_external_uid_length
  CHECK (external_uid IS NULL OR length(external_uid) BETWEEN 1 AND 200);

-- One block per feed entry per link: a re-read updates it, it never doubles it.
CREATE UNIQUE INDEX IF NOT EXISTS inventory_blocks_link_uid_key
  ON inventory_blocks (calendar_link_id, external_uid)
  WHERE calendar_link_id IS NOT NULL AND external_uid IS NOT NULL;

CREATE INDEX IF NOT EXISTS inventory_blocks_link_idx
  ON inventory_blocks (calendar_link_id, status)
  WHERE calendar_link_id IS NOT NULL;

ALTER TABLE houses ADD COLUMN IF NOT EXISTS calendar_export_version integer NOT NULL DEFAULT 1 CHECK (calendar_export_version >= 1);
