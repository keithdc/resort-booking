-- 050: the "Full cancellation terms" wording of each property can be set by the owner.
--
-- Until now the three standard sentences under the refund ladder (how days are counted, what happens when the property
-- cancels, and that the 14-day withdrawal right does not apply to dated stays) were fixed text in the guest site. A property
-- may now replace them with its own wording.
--
--   terms_text   plain text, up to 1500 characters, paragraphs separated by a blank line. '' (the default) means "show the
--                standard wording", so every existing property looks exactly as before.
--
-- Display only: refunds are still worked out from the tiers saved with each booking, never from this text.
-- Safe on existing data (a new column with a default) and replayable (IF NOT EXISTS).

ALTER TABLE property_rebook_settings
  ADD COLUMN IF NOT EXISTS terms_text text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'property_rebook_settings_terms_text_length') THEN
    ALTER TABLE property_rebook_settings
      ADD CONSTRAINT property_rebook_settings_terms_text_length CHECK (char_length(terms_text) <= 1500);
  END IF;
END $$;
