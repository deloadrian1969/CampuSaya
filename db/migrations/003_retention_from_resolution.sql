-- Update 30-day retention scan index to target resolved cases using resolution/updated timestamp
DROP INDEX IF EXISTS idx_incidents_retention_scan;

CREATE INDEX IF NOT EXISTS idx_incidents_retention_scan
  ON incidents (updated_at)
  WHERE is_anonymized = FALSE AND LOWER(TRIM(status)) = 'resolved';
