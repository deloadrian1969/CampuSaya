-- Add 30-day data retention / anonymization tracking columns to incidents
ALTER TABLE incidents
  ADD COLUMN IF NOT EXISTS is_anonymized BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS anonymized_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_incidents_retention_scan
  ON incidents (is_anonymized, created_at)
  WHERE is_anonymized = FALSE;
