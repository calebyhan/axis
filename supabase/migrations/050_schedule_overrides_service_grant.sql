-- schedule_overrides was created (023_schedule_overrides.sql) without a service_role grant,
-- unlike every other user-owned table. The coach's admin-client queries (and the notification
-- cron job) need to read it directly, bypassing RLS via the service role, the same way they
-- already read weekly_schedule/day_types/activities.
GRANT ALL ON schedule_overrides TO service_role;
