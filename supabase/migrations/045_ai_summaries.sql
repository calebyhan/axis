CREATE TABLE ai_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  summary_type TEXT NOT NULL CHECK (summary_type IN ('run', 'workout', 'weekly')),
  subject_id TEXT NOT NULL, -- activity id for run/workout, week_start date-key for weekly
  content TEXT NOT NULL,
  model TEXT NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, summary_type, subject_id)
);

CREATE INDEX idx_ai_summaries_lookup ON ai_summaries (user_id, summary_type, subject_id);

ALTER TABLE ai_summaries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users_own_ai_summaries" ON ai_summaries
  FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ai_summaries TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ai_summaries TO service_role;
