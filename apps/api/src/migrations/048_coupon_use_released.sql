-- 048: a coupon use comes back when the booking is cancelled (docs/04 discounts, docs/13 section 16).
--
-- Owner decision: a guest who cancels a booking made with a coupon can use that coupon again. Until now a cancelled
-- booking kept its use, both toward the discount's maximum number of uses and toward "once per guest" (046).
--
--   discount_redemptions.released_at   set (inside the cancel transaction) when the booking is cancelled. The row stays
--                                      as the record of what happened; it just stops counting. NULL = the use stands.
--   discount_redemptions_one_use_per_email_key
--                                      the unique index now covers only rows that still stand (released_at IS NULL), so a
--                                      released use no longer blocks the same email.
--
-- Safe on existing data: one nullable column; cancelled bookings made before this migration keep their use (their rows are
-- not released retroactively: the owner can decide to release them by hand, see docs/17). Replayable.

ALTER TABLE discount_redemptions ADD COLUMN IF NOT EXISTS released_at timestamptz;

DROP INDEX IF EXISTS discount_redemptions_one_use_per_email_key;
CREATE UNIQUE INDEX IF NOT EXISTS discount_redemptions_one_use_per_email_key
  ON discount_redemptions (discount_id, email_key)
  WHERE email_key IS NOT NULL AND released_at IS NULL;
