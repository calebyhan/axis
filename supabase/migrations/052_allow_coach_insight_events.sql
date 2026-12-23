-- 051 added the coach check-in notification without allowing its kind here, so its send record was
-- always rejected and the check-in repeated on every cron run.
ALTER TABLE notification_events
  DROP CONSTRAINT IF EXISTS notification_events_kind_check;

ALTER TABLE notification_events
  ADD CONSTRAINT notification_events_kind_check
  CHECK (kind IN ('today_plan', 'pending_strava_link', 'plan_nudge', 'weekly_review', 'coach_insight'));
