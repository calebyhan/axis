-- Totals for the Stats page. Fitness and personal records depend on every set ever logged, and
-- sending all of those to the app on each visit gets slower with every workout. These return one row
-- per workout, or one per exercise in a workout, instead.
--
-- All three run with the caller's own permissions and only ever read the caller's workouts.

CREATE OR REPLACE FUNCTION public.workout_totals(p_before TIMESTAMPTZ)
RETURNS TABLE (
  activity_id UUID,
  start_time TIMESTAMPTZ,
  sets INT,
  volume DOUBLE PRECISION,
  raw_load DOUBLE PRECISION -- SUM(reps * weight * rpe), before the scaling in training-load.ts
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    a.id,
    a.start_time,
    COUNT(*)::INT,
    SUM(s.reps * s.weight)::DOUBLE PRECISION,
    SUM(s.reps * s.weight * COALESCE(s.rpe, 7))::DOUBLE PRECISION
  FROM activities a
  JOIN session_sets s ON s.activity_id = a.id
  WHERE a.user_id = auth.uid()
    AND a.type = 'workout'
    AND a.start_time < p_before
  GROUP BY a.id, a.start_time;
$$;

-- p_from NULL means from the first workout. The best set is the one with the highest estimated 1RM
-- (the formula in e1rm.ts), earliest first when tied. effort_score also credits reps left in
-- reserve, so the same weight and reps at a lower RPE counts as progress (see lift-progress.ts).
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
      s.weight * (1 + (s.reps + 10 - COALESCE(s.rpe, 7)) / 30.0) AS effort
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

CREATE OR REPLACE FUNCTION public.exercise_bests_before(p_before TIMESTAMPTZ)
RETURNS TABLE (exercise_id UUID, best_e1rm DOUBLE PRECISION)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    s.exercise_id,
    MAX(CASE WHEN s.reps = 1 THEN s.weight ELSE s.weight * (1 + s.reps / 30.0) END)::DOUBLE PRECISION
  FROM activities a
  JOIN session_sets s ON s.activity_id = a.id
  WHERE a.user_id = auth.uid()
    AND a.type = 'workout'
    AND a.start_time < p_before
  GROUP BY s.exercise_id;
$$;

REVOKE EXECUTE ON FUNCTION public.workout_totals(TIMESTAMPTZ) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.exercise_session_stats(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.exercise_bests_before(TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workout_totals(TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.exercise_session_stats(TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.exercise_bests_before(TIMESTAMPTZ) TO authenticated;
