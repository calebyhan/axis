import { detectDeload } from "@/lib/deload";
import { resolveActiveHRZones, type HRZone } from "@/lib/hr-zones";
import { detectStall, PROGRESS_WINDOW_DAYS, type LiftStall } from "@/lib/lift-progress";
import { getAuthUser, getUserTimeZone } from "@/lib/queries/profile";
import { getStatsRangeBounds } from "@/lib/stats-ranges";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { createClient } from "@/lib/supabase/server";
import { addDateKeyDays, zonedDateKey, zonedDateTimeToUtc } from "@/lib/time-zone";
import { buildDailyTrainingLoads, computeATLCTLTSB, type TrainingLoadActivityInput, type TrainingLoadPoint } from "@/lib/training-load";
import { computeSuggestedWeeklyLoad } from "@/lib/volume-recommendation";

/** One row per workout, from `workout_totals()`. */
export interface WorkoutTotalsRow {
  activity_id: string;
  start_time: string;
  sets: number;
  volume: number;
  raw_load: number;
}

/** One row per exercise in a workout, from `exercise_session_stats()`. */
export interface ExerciseSessionRow {
  activity_id: string;
  exercise_id: string;
  start_time: string;
  sets: number;
  volume: number;
  best_weight: number;
  best_reps: number;
  best_set_number: number;
  best_created_at: string;
  effort_score: number;
}

export interface StalledExercise extends LiftStall {
  exerciseId: string;
}

export interface DeloadNotice {
  reasons: string[];
  /** Weekly training load to aim for, and the usual one. Null until there are enough full weeks. */
  targetTL: number | null;
  usualTL: number | null;
}

export type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export function fetchExerciseSessions(supabase: SupabaseServerClient, from: string | null, before: string) {
  return fetchAllRows<ExerciseSessionRow, { message: string }>(() =>
    supabase
      .rpc("exercise_session_stats", { p_from: from, p_before: before })
      .order("start_time")
      .order("activity_id")
      .order("exercise_id")
  );
}

export function fetchWorkoutTotals(supabase: SupabaseServerClient, before: string) {
  return fetchAllRows<WorkoutTotalsRow, { message: string }>(() =>
    supabase.rpc("workout_totals", { p_before: before }).order("start_time").order("activity_id")
  );
}

/** The first moment stall detection looks at. */
export function progressWindowStart(todayKey: string, timeZone: string): string {
  return zonedDateTimeToUtc(addDateKeyDays(todayKey, -PROGRESS_WINDOW_DAYS), timeZone).toISOString();
}

/** Fitness, fatigue and form for every day from the first activity through today. */
export function trainingLoadHistory(
  runs: TrainingLoadActivityInput[],
  workouts: WorkoutTotalsRow[],
  todayKey: string,
  timeZone: string,
  hrZones: HRZone[]
): TrainingLoadPoint[] {
  const firstDate = [...runs, ...workouts].map((item) => zonedDateKey(item.start_time, timeZone)).sort()[0];
  if (!firstDate) return [];

  // Each workout's sets are already multiplied out and added up by the database.
  const strength = workouts.map((workout) => ({ start_time: workout.start_time, reps: 1, weight: workout.raw_load, rpe: 1 }));
  return computeATLCTLTSB(buildDailyTrainingLoads(runs, strength, firstDate, todayKey, timeZone, hrZones));
}

export function findStalledExercises(rows: ExerciseSessionRow[], now: Date): StalledExercise[] {
  return Array.from(Map.groupBy(rows, (row) => row.exercise_id)).flatMap(([exerciseId, sessions]) => {
    const stall = detectStall(sessions.map((row) => ({ startTime: row.start_time, score: row.effort_score })), now);
    return stall ? [{ exerciseId, ...stall }] : [];
  });
}

/** The same advice as the Stats page, for places that only show it when a deload is due. */
export async function getDeloadNotice(): Promise<DeloadNotice | null> {
  const [supabase, timeZone, user] = await Promise.all([createClient(), getUserTimeZone(), getAuthUser()]);
  if (!user) return null;

  const now = new Date();
  const { endDateKey, endExclusiveInstant } = getStatsRangeBounds("week", timeZone, now);
  const [runsRes, workoutsRes, sessionsRes, zonesRes] = await Promise.all([
    fetchAllRows(() =>
      supabase
        .from("activities")
        .select("type, source, start_time, duration, avg_heartrate, suffer_score")
        .in("type", ["run", "manual_run"])
        .lt("start_time", endExclusiveInstant)
        .order("start_time")
        .order("id")
    ),
    fetchWorkoutTotals(supabase, endExclusiveInstant),
    fetchExerciseSessions(supabase, progressWindowStart(endDateKey, timeZone), endExclusiveInstant),
    supabase.from("profiles").select("hr_zones, hr_zone_method, max_heart_rate, strava_hr_zones").eq("id", user.id).maybeSingle(),
  ]);

  const error = runsRes.error ?? workoutsRes.error ?? sessionsRes.error ?? zonesRes.error;
  if (error) {
    // Part of the history would give wrong advice.
    console.error("[query] deload notice failed", error.message);
    return null;
  }

  const points = trainingLoadHistory(
    (runsRes.data ?? []) as TrainingLoadActivityInput[],
    workoutsRes.data ?? [],
    endDateKey,
    timeZone,
    resolveActiveHRZones(zonesRes.data)
  );
  const deload = detectDeload(points, findStalledExercises(sessionsRes.data ?? [], now).length);
  if (!deload?.recommended) return null;

  const target = computeSuggestedWeeklyLoad(points, deload);
  return { reasons: deload.reasons, targetTL: target?.suggestedWeeklyTL ?? null, usualTL: target?.baselineWeeklyTL ?? null };
}
