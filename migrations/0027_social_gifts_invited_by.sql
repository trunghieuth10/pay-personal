-- Add invited_by ("Khách của") column to social_gifts for host-side grouping/filtering
ALTER TABLE social_gifts ADD COLUMN invited_by TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_social_gifts_invited_by ON social_gifts (invited_by);
