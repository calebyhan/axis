-- Proactive coach check-in notification preferences, mirroring the existing weekly_review_*
-- columns exactly.
ALTER TABLE notification_preferences
  ADD COLUMN coach_insight_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN coach_insight_day INT NOT NULL DEFAULT 0 CHECK (coach_insight_day >= 0 AND coach_insight_day <= 6),
  ADD COLUMN coach_insight_time TIME NOT NULL DEFAULT '18:30';

-- Marks a coach_conversations row as system-generated (e.g. the proactive weekly check-in),
-- so it can be found/reused without relying on the user-editable `title` column.
ALTER TABLE coach_conversations
  ADD COLUMN kind TEXT;
