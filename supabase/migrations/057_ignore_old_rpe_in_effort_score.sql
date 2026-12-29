-- Stall detection no longer uses RPE typed in per set. Most of it was habit, and mixing it with the 7
-- an unrated set gets now would look like a lift getting harder. Only the RPE behind an Easy / Good /
-- Hard answer counts, as in lift-progress.ts. Everything else is unchanged.
CREATE OR REPLACE FUNCTION public.exercise_session_stats(p_from TIMESTAMPTZ, p_before TIMESTAMPTZ)
RETURNS TABLE (
  activity_id UUID,
  exercise_id UUID,
  start_time TIMESTAMPTZ,
  sets INT,
  volume DOUBLE PRECISION,
  best_e1rm DOUBLE PRECISION,
  best_weight DOUBLE PRECISION,
  best_reps INT,
  best_set_number INT,
  best_created_at TIMESTAMPTZ,
  effort_score DOUBLE PRECISION
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH scored AS (
    SELECT
      s.activity_id,
      s.exercise_id,
      a.start_time,
      s.reps,
      s.weight,
      s.set_number,
      s.created_at,
      CASE WHEN s.reps = 1 THEN s.weight ELSE s.weight * (1 + s.reps / 30.0) END AS e1rm,
      s.weight * (1 + (s.reps + 10 - CASE WHEN s.feel IS NULL THEN 7 ELSE COALESCE(s.rpe, 7) END) / 30.0) AS effort
    FROM activities a
    JOIN session_sets s ON s.activity_id = a.id
    WHERE a.user_id = auth.uid()
      AND a.type = 'workout'
      AND a.start_time < p_before
      AND (p_from IS NULL OR a.start_time >= p_from)
  ),
  best AS (
    SELECT DISTINCT ON (activity_id, exercise_id) *
    FROM scored
    ORDER BY activity_id, exercise_id, e1rm DESC, created_at, set_number
  ),
  totals AS (
    SELECT activity_id, exercise_id, COUNT(*)::INT AS sets, SUM(reps * weight) AS volume, MAX(effort) AS effort
    FROM scored
    GROUP BY activity_id, exercise_id
  )
  SELECT
    b.activity_id,
    b.exercise_id,
    b.start_time,
    t.sets,
    t.volume::DOUBLE PRECISION,
    b.e1rm::DOUBLE PRECISION,
    b.weight::DOUBLE PRECISION,
    b.reps,
    b.set_number,
    b.created_at,
    t.effort::DOUBLE PRECISION
  FROM best b
  JOIN totals t USING (activity_id, exercise_id);
$$;
