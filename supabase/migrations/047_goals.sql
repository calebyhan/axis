CREATE TABLE goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  metric TEXT CHECK (metric IN (
    '5k_time', '10k_time', 'half_marathon_time', 'marathon_time',
    'ftp', 'bench_1rm', 'squat_1rm', 'deadlift_1rm', 'overhead_press_1rm',
    'body_weight', 'weekly_run_volume', 'weekly_strength_sessions', 'custom'
  )),
  target_value NUMERIC,
  target_unit TEXT,
  target_date DATE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'abandoned')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_goals_user_status ON goals (user_id, status);

ALTER TABLE goals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users_own_goals" ON goals
  FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE goals TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE goals TO service_role;
