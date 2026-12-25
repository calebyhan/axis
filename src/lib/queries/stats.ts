import type { AdherenceWeek } from "@/lib/adherence";
import { classifyTrend, type WeightTrend } from "@/lib/body-weight-trend";
import type { CalendarActivity, CalendarDatePlan } from "@/lib/calendar";
import { detectDeload, type DeloadAdvice } from "@/lib/deload";
import { DEFAULT_MAX_HEART_RATE, resolveActiveHRZones, type HRZone } from "@/lib/hr-zones";
import { detectStall, PROGRESS_WINDOW_DAYS, type LiftStall } from "@/lib/lift-progress";
import { addMuscleTagSets, muscleTagSummaries } from "@/lib/muscle-tags";
import { normalizePaceZones } from "@/lib/pace-zones";
import { localDateStr } from "@/lib/planner";
import {
  adherenceWeekStarts,
  deriveAdherenceWeeks,
  getAdherenceHistory,
  getCurrentWeekAdherence,
  getPlannedSlotSnapshotsInRange,
  getVisibleStart,
  snapshotsToDatePlans,
} from "@/lib/queries/adherence";
import { getAuthUser, getUserTimeZone } from "@/lib/queries/profile";
import {
  getPreviousStatsRangeBounds,
  getStatsChartBucketDateKey,
  getStatsRangeBounds,
  type StatsRangeBounds,
  type TimeRange,
} from "@/lib/stats-ranges";
import { computeStrengthBalance, strengthInputsFromExerciseSets, type StrengthSetDescriptor } from "@/lib/strength-balance";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { createClient } from "@/lib/supabase/server";
import { addDateKeyDays, dateKeyToLocalDate, formatZonedDate, startOfWeekDateKey, zonedDateKey, zonedDateTimeToUtc } from "@/lib/time-zone";
import { buildDailyTrainingLoads, computeATLCTLTSB, type DailyLoad, type TrainingLoadPoint } from "@/lib/training-load";
import { computeSuggestedWeeklyLoad, type VolumeRecommendation } from "@/lib/volume-recommendation";
import { deriveWorkoutPersonalRecords, type WorkoutPersonalRecord } from "@/lib/workout-prs";
import type { Activity, BestEffort, MovementPattern, MuscleGroup, MuscleHeatmapDetails, MuscleTag } from "@/types";

export type { WorkoutPersonalRecord };

export interface StatsOverviewSnapshot {
  activeDays: number;
  totalSessions: number;
  workoutSessions: number;
  totalSets: number;
  totalVolume: number;
  runDistanceKm: number;
  runCount: number;
  bestPace: number | null;
  avgHR: number | null;
  bodyWeight: number | null;
  bodyWeightDelta: number | null;
  weighIns: number;
}

export interface HistoricalPlanCalendarData {
  activities: CalendarActivity[];
  datePlans: CalendarDatePlan[];
  todayKey: string;
}

export interface StalledLift extends LiftStall {
  exerciseId: string;
  name: string;
}

export interface TrainingAdvice {
  deload: DeloadAdvice | null;
  volume: VolumeRecommendation | null;
  stalledLifts: StalledLift[];
}

/** One row per workout, from `workout_totals()`. */
interface WorkoutTotalsRow {
  activity_id: string;
  start_time: string;
  sets: number;
  volume: number;
  raw_load: number;
}

/** One row per exercise in a workout, from `exercise_session_stats()`. */
interface ExerciseSessionRow {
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

interface ExerciseRow {
  id: string;
  name: string;
  primary_muscles: MuscleGroup[] | null;
  secondary_muscles: MuscleGroup[] | null;
  muscle_tags: string[] | null;
  movement_pattern: MovementPattern;
}

type StatsActivity = Pick<
  Activity,
  "id" | "name" | "type" | "source" | "start_time" | "day_type_id" | "duration" | "distance" | "avg_pace" | "avg_heartrate" | "max_heartrate" | "suffer_score"
> & { date: string };

function normalizeRelation<T>(raw: unknown): T | null {
  if (!raw) return null;
  return (Array.isArray(raw) ? raw[0] : raw) as T;
}

function setLabel(count: number): string {
  return `${count} set${count === 1 ? "" : "s"}`;
}

function workoutDateLabel(startTime: string, timeZone: string): string {
  return formatZonedDate(startTime, timeZone, {
    month: "short",
    day: "numeric",
  });
}

function emptyVolumeBuckets(range: TimeRange, startDateKey: string | null, endDateKey: string): Map<string, number> {
  const buckets = new Map<string, number>();
  if (range !== "week" || !startDateKey) return buckets;

  for (let date = startDateKey; date <= endDateKey; date = addDateKeyDays(date, 1)) {
    buckets.set(date, 0);
  }

  return buckets;
}

function isRun(activity: { type: string }): boolean {
  return activity.type === "run" || activity.type === "manual_run";
}

function inBounds(instant: string, bounds: StatsRangeBounds): boolean {
  const time = Date.parse(instant);
  return (!bounds.startInstant || time >= Date.parse(bounds.startInstant)) && time < Date.parse(bounds.endExclusiveInstant);
}

function volumeOverTime(workouts: WorkoutTotalsRow[], range: TimeRange, bounds: StatsRangeBounds, timeZone: string) {
  if (!workouts.some((workout) => workout.volume > 0)) return [];

  const volumeByPeriod = emptyVolumeBuckets(range, bounds.startDateKey, bounds.endDateKey);
  for (const workout of workouts) {
    const period = getStatsChartBucketDateKey(range, zonedDateKey(workout.start_time, timeZone), bounds.startDateKey);
    volumeByPeriod.set(period, (volumeByPeriod.get(period) ?? 0) + workout.volume);
  }

  return Array.from(volumeByPeriod.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, volume]) => ({ period, volume: Math.round(volume) }));
}

function overviewSnapshot(
  activities: StatsActivity[],
  workouts: WorkoutTotalsRow[],
  body: { body_weight: number }[]
): StatsOverviewSnapshot {
  const runs = activities.filter(isRun);
  const heartRateRuns = runs.filter((run) => run.avg_heartrate != null);
  const paces = runs.flatMap((run) => (run.avg_pace ? [run.avg_pace] : []));
  const firstWeight = body[0]?.body_weight ?? null;
  const lastWeight = body[body.length - 1]?.body_weight ?? null;

  return {
    activeDays: new Set(activities.map((activity) => activity.date)).size,
    totalSessions: activities.length,
    workoutSessions: activities.filter((activity) => activity.type === "workout").length,
    totalSets: workouts.reduce((sum, workout) => sum + workout.sets, 0),
    totalVolume: Math.round(workouts.reduce((sum, workout) => sum + workout.volume, 0)),
    runDistanceKm: runs.reduce((sum, run) => sum + (run.distance ?? 0), 0) / 1000,
    runCount: runs.length,
    bestPace: paces.length > 0 ? Math.min(...paces) : null,
    avgHR:
      heartRateRuns.length > 0
        ? Math.round(heartRateRuns.reduce((sum, run) => sum + (run.avg_heartrate ?? 0), 0) / heartRateRuns.length)
        : null,
    bodyWeight: lastWeight,
    bodyWeightDelta: firstWeight !== null && lastWeight !== null ? lastWeight - firstWeight : null,
    weighIns: body.length,
  };
}

function workoutSummary(
  sessionCount: number,
  rows: ExerciseSessionRow[],
  exercises: Map<string, ExerciseRow>,
  timeZone: string
) {
  const exerciseVolume = new Map<string, { name: string; volume: number; sets: number }>();
  const coverage: Partial<Record<MuscleGroup, number>> = {};
  const detailBuckets: Partial<Record<MuscleGroup, Map<string, { label: string; count: number; sortTime: number }>>> = {};
  const tagBuckets: Partial<Record<MuscleGroup, Map<MuscleTag, number>>> = {};
  const balanceRows: StrengthSetDescriptor[] = [];
  let totalSets = 0;
  let totalVolume = 0;

  for (const row of rows) {
    const exercise = exercises.get(row.exercise_id);
    if (!exercise) continue;

    const total = exerciseVolume.get(row.exercise_id) ?? { name: exercise.name, volume: 0, sets: 0 };
    exerciseVolume.set(row.exercise_id, { name: exercise.name, volume: total.volume + row.volume, sets: total.sets + row.sets });
    totalSets += row.sets;
    totalVolume += row.volume;
    balanceRows.push({
      exerciseId: row.exercise_id,
      name: exercise.name,
      movementPattern: exercise.movement_pattern,
      primaryMuscles: exercise.primary_muscles,
      secondaryMuscles: exercise.secondary_muscles,
      muscleTags: exercise.muscle_tags,
      sets: row.sets,
    });
    addMuscleTagSets(tagBuckets, exercise.muscle_tags, row.sets);

    const label = `${workoutDateLabel(row.start_time, timeZone)} - ${exercise.name}`;
    const key = `${row.start_time}:${row.exercise_id}`;
    for (const muscle of exercise.primary_muscles ?? []) {
      coverage[muscle] = (coverage[muscle] ?? 0) + row.sets;

      const bucket = detailBuckets[muscle] ?? new Map<string, { label: string; count: number; sortTime: number }>();
      const item = bucket.get(key) ?? { label, count: 0, sortTime: Date.parse(row.start_time) };
      item.count += row.sets;
      bucket.set(key, item);
      detailBuckets[muscle] = bucket;
    }
  }

  const topExercises = Array.from(exerciseVolume.values())
    .sort((a, b) => b.volume - a.volume)
    .slice(0, 5)
    .map((e) => ({ name: e.name, volume: Math.round(e.volume), sets: e.sets }));

  const detailMuscles = new Set<MuscleGroup>([
    ...(Object.keys(detailBuckets) as MuscleGroup[]),
    ...(Object.keys(tagBuckets) as MuscleGroup[]),
  ]);

  const muscleDetails = Object.fromEntries(
    Array.from(detailMuscles).map((muscle) => [
      muscle,
      {
        items: Array.from((detailBuckets[muscle] ?? new Map()).values())
          .sort((a, b) => b.sortTime - a.sortTime || b.count - a.count || a.label.localeCompare(b.label))
          .map((item) => `${item.label} (${setLabel(item.count)})`),
        tags: muscleTagSummaries(tagBuckets[muscle]),
      },
    ])
  ) as MuscleHeatmapDetails;

  return {
    sessionCount,
    totalSets,
    totalVolume: Math.round(totalVolume),
    topExercises,
    muscleCoverage: coverage,
    muscleDetails,
    strengthBalance: computeStrengthBalance(strengthInputsFromExerciseSets(balanceRows), { scopeLabel: "this period", nudgeLimit: 1 }),
  };
}

/** Fitness, fatigue and form for every day from the first activity through today. */
function trainingLoadHistory(
  runs: StatsActivity[],
  workouts: WorkoutTotalsRow[],
  todayKey: string,
  timeZone: string,
  hrZones: HRZone[]
): TrainingLoadPoint[] {
  const firstDate = [...runs.map((run) => run.date), ...workouts.map((workout) => zonedDateKey(workout.start_time, timeZone))].sort()[0];
  if (!firstDate) return [];

  // Each workout's sets are already multiplied out and added up by the database.
  const strength = workouts.map((workout) => ({ start_time: workout.start_time, reps: 1, weight: workout.raw_load, rpe: 1 }));
  return computeATLCTLTSB(buildDailyTrainingLoads(runs, strength, firstDate, todayKey, timeZone, hrZones));
}

/** The part of `points` inside the range, with empty days where the range starts before the history does. */
function visibleTrainingLoad(points: TrainingLoadPoint[], startDateKey: string | null): TrainingLoadPoint[] {
  if (!startDateKey || points.length === 0) return points;

  const emptyDays: TrainingLoadPoint[] = [];
  for (let date = startDateKey; date < points[0].date; date = addDateKeyDays(date, 1)) {
    emptyDays.push({ date, atl: 0, ctl: 0, tsb: 0, dailyTL: 0 });
  }
  return [...emptyDays, ...points.filter((point) => point.date >= startDateKey)];
}

function findStalledLifts(rows: ExerciseSessionRow[], exercises: Map<string, ExerciseRow>, now: Date): StalledLift[] {
  return Array.from(Map.groupBy(rows, (row) => row.exercise_id))
    .flatMap(([exerciseId, sessions]) => {
      const name = exercises.get(exerciseId)?.name;
      const stall = detectStall(sessions.map((row) => ({ startTime: row.start_time, score: row.effort_score })), now);
      return name && stall ? [{ exerciseId, name, ...stall }] : [];
    })
    .sort((a, b) => Number(b.slipping) - Number(a.slipping) || b.sessions - a.sessions || a.name.localeCompare(b.name));
}

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

function fetchExerciseSessions(supabase: SupabaseServerClient, from: string | null, before: string) {
  return fetchAllRows<ExerciseSessionRow, { message: string }>(() =>
    supabase
      .rpc("exercise_session_stats", { p_from: from, p_before: before })
      .order("start_time")
      .order("activity_id")
      .order("exercise_id")
  );
}

/** Each exercise's best before `before`. Nothing comes before "from the first workout" (null). */
async function fetchPriorBests(supabase: SupabaseServerClient, before: string | null) {
  if (!before) return { data: [], error: null };
  return fetchAllRows<{ exercise_id: string; best_e1rm: number }, { message: string }>(() =>
    supabase.rpc("exercise_bests_before", { p_before: before }).order("exercise_id")
  );
}

function personalRecords(
  rows: ExerciseSessionRow[],
  priorBests: { exercise_id: string; best_e1rm: number }[],
  exercises: Map<string, Pick<ExerciseRow, "name">>,
  bounds: StatsRangeBounds,
  timeZone: string
): WorkoutPersonalRecord[] {
  return deriveWorkoutPersonalRecords(
    rows.map((row) => ({
      id: `${row.activity_id}:${row.exercise_id}`,
      exercise_id: row.exercise_id,
      set_number: row.best_set_number,
      reps: row.best_reps,
      weight: row.best_weight,
      created_at: row.best_created_at,
      activities: { id: row.activity_id, start_time: row.start_time },
      exercises: exercises.get(row.exercise_id),
    })),
    {
      startInstant: bounds.startInstant,
      endExclusiveInstant: bounds.endExclusiveInstant,
      timeZone,
      priorBests: new Map(priorBests.map((best) => [best.exercise_id, best.best_e1rm])),
    }
  );
}

export async function getWorkoutPersonalRecords(range: TimeRange): Promise<WorkoutPersonalRecord[]> {
  const [supabase, timeZone] = await Promise.all([createClient(), getUserTimeZone()]);
  const bounds = getStatsRangeBounds(range, timeZone);
  const [sessionsRes, bestsRes, exercisesRes] = await Promise.all([
    fetchExerciseSessions(supabase, bounds.startInstant, bounds.endExclusiveInstant),
    fetchPriorBests(supabase, bounds.startInstant),
    supabase.from("exercises").select("id, name"),
  ]);

  const error = sessionsRes.error ?? bestsRes.error ?? exercisesRes.error;
  if (error) {
    // Without earlier bests every set would look like a record.
    console.error("[query] getWorkoutPersonalRecords failed", error.message);
    return [];
  }

  const exercises = new Map((exercisesRes.data ?? []).map((exercise) => [exercise.id as string, exercise as { name: string }]));
  return personalRecords(sessionsRes.data ?? [], bestsRes.data ?? [], exercises, bounds, timeZone);
}

/**
 * Everything the Stats page shows for `range`. The tabs overlap heavily, so each table is read once
 * and every tab is derived from those rows. Anything that depends on the full history is added up by
 * the database first (054_stats_aggregates.sql).
 */
export async function getStatsData(range: TimeRange) {
  const [supabase, timeZone, user] = await Promise.all([createClient(), getUserTimeZone(), getAuthUser()]);
  const now = new Date();
  const bounds = getStatsRangeBounds(range, timeZone);
  const previousBounds = getPreviousStatsRangeBounds(range, timeZone);
  const visibleStart = getVisibleStart(range, user?.created_at, timeZone);
  const predictionStart = now.getTime() - 365 * 86_400_000;
  const progressStart = zonedDateTimeToUtc(addDateKeyDays(bounds.endDateKey, -PROGRESS_WINDOW_DAYS), timeZone).toISOString();

  // Null means "from the first one", which only the All range needs.
  const sessionsFrom = bounds.startInstant && (bounds.startInstant < progressStart ? bounds.startInstant : progressStart);
  const effortsFrom = bounds.startInstant && new Date(Math.min(Date.parse(bounds.startInstant), predictionStart)).toISOString();
  const weightsFrom = bounds.startDateKey && previousBounds?.startDateKey;

  const [activitiesRes, effortsRes, weightsRes, workoutsRes, sessionsRes, bestsRes, exercisesRes, zonesRes, plan] = await Promise.all([
    fetchAllRows(() =>
      supabase
        .from("activities")
        .select("id, name, type, source, start_time, day_type_id, duration, distance, avg_pace, avg_heartrate, max_heartrate, suffer_score")
        .order("start_time")
        .order("id")
    ),
    fetchAllRows(() => {
      const query = supabase
        .from("activities")
        .select("id, best_efforts")
        .in("type", ["run", "manual_run"])
        .not("best_efforts", "is", null)
        .order("id");
      return effortsFrom ? query.gte("start_time", effortsFrom) : query;
    }),
    fetchAllRows(() => {
      const query = supabase
        .from("daily_checkins")
        .select("date, body_weight")
        .lt("date", bounds.endExclusiveDateKey)
        .order("date")
        .order("id");
      return weightsFrom ? query.gte("date", weightsFrom) : query;
    }),
    fetchAllRows<WorkoutTotalsRow, { message: string }>(() =>
      supabase.rpc("workout_totals", { p_before: bounds.endExclusiveInstant }).order("start_time").order("activity_id")
    ),
    fetchExerciseSessions(supabase, sessionsFrom, bounds.endExclusiveInstant),
    fetchPriorBests(supabase, sessionsFrom),
    fetchAllRows(() =>
      supabase
        .from("exercises")
        .select("id, name, primary_muscles, secondary_muscles, muscle_tags, movement_pattern")
        .order("id")
    ),
    user
      ? supabase
          .from("profiles")
          .select("hr_zones, hr_zone_method, max_heart_rate, strava_hr_zones, pace_zones")
          .eq("id", user.id)
          .maybeSingle()
      : { data: null, error: null },
    getPlannedSlotSnapshotsInRange(visibleStart, dateKeyToLocalDate(bounds.endDateKey), timeZone),
  ]);

  for (const [label, error] of [
    ["activities", activitiesRes.error],
    ["best efforts", effortsRes.error],
    ["weights", weightsRes.error],
    ["workout totals", workoutsRes.error],
    ["exercise sessions", sessionsRes.error],
    ["earlier bests", bestsRes.error],
    ["exercises", exercisesRes.error],
    ["zones", zonesRes.error],
  ] as const) {
    if (error) console.error(`[query] stats ${label} failed`, error.message);
  }

  const effortsById = new Map((effortsRes.data ?? []).map((row) => [row.id as string, row.best_efforts as BestEffort[]]));
  const allActivities: StatsActivity[] = ((activitiesRes.data ?? []) as Omit<StatsActivity, "date">[]).map((activity) => ({
    ...activity,
    date: zonedDateKey(activity.start_time, timeZone),
  }));
  const pastActivities = allActivities.filter((activity) => activity.date <= bounds.endDateKey);
  const activities = pastActivities.filter((activity) => inBounds(activity.start_time, bounds));
  const workouts = workoutsRes.data ?? [];
  const sessions = sessionsRes.data ?? [];
  const exercises = new Map(((exercisesRes.data ?? []) as ExerciseRow[]).map((exercise) => [exercise.id, exercise]));
  const weights = (weightsRes.data ?? []) as { date: string; body_weight: number }[];

  const hrZones = resolveActiveHRZones(zonesRes.data);
  const fullLoad = trainingLoadHistory(pastActivities.filter(isRun), workouts, bounds.endDateKey, timeZone, hrZones);
  const stalledLifts = findStalledLifts(sessions, exercises, now);
  const deload = detectDeload(fullLoad, stalledLifts.length);

  const predictionActivities = allActivities.filter((activity) => isRun(activity) && Date.parse(activity.start_time) >= predictionStart);
  const profileMaxHR = zonesRes.data?.max_heart_rate ?? DEFAULT_MAX_HEART_RATE;
  const observedMaxHR = predictionActivities.reduce((max, activity) => Math.max(max, activity.max_heartrate ?? 0), 0);

  return {
    volume: volumeOverTime(workouts.filter((workout) => inBounds(workout.start_time, bounds)), range, bounds, timeZone),
    running: activities.filter(isRun).map((run) => ({
      id: run.id,
      name: run.name,
      start_time: run.start_time,
      date: run.date,
      distance: run.distance,
      avg_pace: run.avg_pace,
      suffer_score: run.suffer_score,
      duration: run.duration,
      avg_heartrate: run.avg_heartrate,
      best_efforts: effortsById.get(run.id) ?? null,
    })),
    body: weights.filter((row) => !bounds.startDateKey || row.date >= bounds.startDateKey),
    workoutSummary: workoutSummary(
      activities.filter((activity) => activity.type === "workout").length,
      sessions.filter((row) => inBounds(row.start_time, bounds)),
      exercises,
      timeZone
    ),
    // Without earlier bests every set would look like a record.
    personalRecords: bestsRes.error ? [] : personalRecords(sessions, bestsRes.data ?? [], exercises, bounds, timeZone),
    trainingLoad: visibleTrainingLoad(fullLoad, bounds.startDateKey),
    advice: { deload, volume: computeSuggestedWeeklyLoad(fullLoad, deload), stalledLifts } satisfies TrainingAdvice,
    adherence: deriveAdherenceWeeks({
      weekStarts: adherenceWeekStarts(visibleStart, timeZone),
      visibleStart: localDateStr(visibleStart),
      snapshots: plan.snapshots,
      dayTypeMap: plan.dayTypeMap,
      // The planning helpers take full activities but only read the columns selected above.
      activities: allActivities as unknown as Activity[],
      now,
      timeZone,
    }) satisfies AdherenceWeek[],
    calendar: {
      activities: range === "all" ? activities.map(({ start_time, type, date }) => ({ start_time, type, date })) : [],
      datePlans: range === "all" ? snapshotsToDatePlans(plan.snapshots, plan.dayTypeMap) : [],
      todayKey: bounds.endDateKey,
    } satisfies HistoricalPlanCalendarData,
    previousOverview: previousBounds
      ? overviewSnapshot(
          pastActivities.filter((activity) => inBounds(activity.start_time, previousBounds)),
          workouts.filter((workout) => inBounds(workout.start_time, previousBounds)),
          weights.filter((row) => row.date >= previousBounds.startDateKey! && row.date < previousBounds.endExclusiveDateKey)
        )
      : null,
    predictions: {
      activities: predictionActivities.map((run) => ({
        id: run.id,
        name: run.name,
        start_time: run.start_time,
        distance: run.distance,
        duration: run.duration,
        avg_pace: run.avg_pace,
        avg_heartrate: run.avg_heartrate,
        max_heartrate: run.max_heartrate,
        suffer_score: run.suffer_score,
        best_efforts: effortsById.get(run.id) ?? null,
      })),
      hrZones,
      paceZones: normalizePaceZones(zonesRes.data?.pace_zones),
      maxHeartRate: Math.max(profileMaxHR, observedMaxHR),
      maxHeartRateSources: { profile: profileMaxHR, observed: observedMaxHR },
    },
  };
}

export interface WeeklySummaryWeek {
  weekStart: string;
  runTL: number;
  strengthTL: number;
  adherenceRate: number | null;
}

export interface WeeklySummaryHighlight {
  label: string;
  magnitude: number;
}

export interface WeeklySummaryContext {
  currentWeek: WeeklySummaryWeek & {
    ctl: number;
    atl: number;
    tsb: number;
    bodyWeightTrend: WeightTrend;
    prCount: number;
    prExerciseNames: string[];
  };
  priorWeeks: WeeklySummaryWeek[];
  highlights: WeeklySummaryHighlight[];
}

function average(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function percentDelta(current: number, baseline: number): number {
  if (baseline <= 0) return current > 0 ? 100 : 0;
  return ((current - baseline) / baseline) * 100;
}

function bucketLoadsByWeek(loads: DailyLoad[]): Map<string, { runTL: number; strengthTL: number }> {
  const byWeek = new Map<string, { runTL: number; strengthTL: number }>();
  for (const load of loads) {
    const weekStart = startOfWeekDateKey(load.date);
    const entry = byWeek.get(weekStart) ?? { runTL: 0, strengthTL: 0 };
    entry.runTL += load.runTL;
    entry.strengthTL += load.strengthTL;
    byWeek.set(weekStart, entry);
  }
  return byWeek;
}

// Assembles cross-domain context (run load, strength load, adherence, body weight) for the
// AI weekly summary. All comparison arithmetic (deltas vs. trailing average) happens here so
// the prompt only ever narrates pre-computed numbers, never raw series.
export async function getWeeklySummaryContext(weekStart: string): Promise<WeeklySummaryContext> {
  const [supabase, timeZone, user] = await Promise.all([createClient(), getUserTimeZone(), getAuthUser()]);

  const priorWeeksCount = 5;
  const rangeStartKey = addDateKeyDays(weekStart, -7 * priorWeeksCount);
  const rangeEndKey = addDateKeyDays(weekStart, 6);
  const rangeStartInstant = zonedDateTimeToUtc(rangeStartKey, timeZone).toISOString();
  const rangeEndExclusiveInstant = zonedDateTimeToUtc(addDateKeyDays(rangeEndKey, 1), timeZone).toISOString();

  const [activitiesRes, setsRes, profileRes, adherenceHistory, currentAdherence, bodyRes, prs] = await Promise.all([
    supabase
      .from("activities")
      .select("type, source, start_time, duration, avg_heartrate, suffer_score")
      .in("type", ["run", "manual_run"])
      .gte("start_time", rangeStartInstant)
      .lt("start_time", rangeEndExclusiveInstant),
    supabase
      .from("session_sets")
      .select("reps, weight, rpe, activities!inner(start_time)")
      .eq("activities.type", "workout")
      .gte("activities.start_time", rangeStartInstant)
      .lt("activities.start_time", rangeEndExclusiveInstant),
    user
      ? supabase
          .from("profiles")
          .select("hr_zones, hr_zone_method, max_heart_rate, strava_hr_zones")
          .eq("id", user.id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    getAdherenceHistory("month"),
    getCurrentWeekAdherence(),
    supabase
      .from("daily_checkins")
      .select("date, body_weight")
      .gte("date", rangeStartKey)
      .lt("date", rangeEndKey)
      .order("date"),
    getWorkoutPersonalRecords("week"),
  ]);

  if (activitiesRes.error) console.error("[query] getWeeklySummaryContext activities failed", activitiesRes.error.message);
  if (setsRes.error) console.error("[query] getWeeklySummaryContext sets failed", setsRes.error.message);
  if (profileRes.error) console.error("[query] getWeeklySummaryContext profile failed", profileRes.error.message);

  const activities = activitiesRes.data ?? [];
  const activeHRZones = resolveActiveHRZones(profileRes.data);

  const strengthSets = (setsRes.data ?? []).flatMap((set) => {
    const act = normalizeRelation<{ start_time: string }>(set.activities);
    if (!act) return [];
    return [{ start_time: act.start_time, reps: set.reps, weight: set.weight, rpe: set.rpe }];
  });

  const loads = buildDailyTrainingLoads(activities, strengthSets, rangeStartKey, rangeEndKey, timeZone, activeHRZones);
  const loadPoints = computeATLCTLTSB(loads);
  const latestPoint = loadPoints[loadPoints.length - 1];
  const weeklyLoads = bucketLoadsByWeek(loads);
  const adherenceByWeek = new Map(adherenceHistory.map((week) => [week.weekStart, week.summary.completionRate]));

  const currentLoad = weeklyLoads.get(weekStart) ?? { runTL: 0, strengthTL: 0 };
  const priorWeeks: WeeklySummaryWeek[] = [];
  for (let i = priorWeeksCount; i >= 1; i--) {
    const priorWeekStart = addDateKeyDays(weekStart, -7 * i);
    const priorLoad = weeklyLoads.get(priorWeekStart) ?? { runTL: 0, strengthTL: 0 };
    priorWeeks.push({
      weekStart: priorWeekStart,
      runTL: Math.round(priorLoad.runTL),
      strengthTL: Math.round(priorLoad.strengthTL),
      adherenceRate: adherenceByWeek.get(priorWeekStart) ?? null,
    });
  }

  const bodyReadings = (bodyRes.data ?? [])
    .filter((row): row is { date: string; body_weight: number } => row.body_weight != null)
    .map((row) => ({ date: dateKeyToLocalDate(row.date), weight: row.body_weight }));

  const priorAvgRunTL = average(priorWeeks.map((w) => w.runTL));
  const priorAvgStrengthTL = average(priorWeeks.map((w) => w.strengthTL));
  const priorAdherenceRates = priorWeeks.map((w) => w.adherenceRate).filter((rate): rate is number => rate != null);
  const priorAvgAdherence = average(priorAdherenceRates);

  const runTLDelta = percentDelta(currentLoad.runTL, priorAvgRunTL);
  const strengthTLDelta = percentDelta(currentLoad.strengthTL, priorAvgStrengthTL);
  const currentAdherenceRate = currentAdherence.summary.completionRate;
  const adherenceDelta = currentAdherenceRate != null && priorAdherenceRates.length > 0
    ? currentAdherenceRate - priorAvgAdherence
    : null;

  const allAdherenceRates = [...priorAdherenceRates, ...(currentAdherenceRate != null ? [currentAdherenceRate] : [])];
  const isLowestAdherenceInWindow = currentAdherenceRate != null && allAdherenceRates.length > 1
    && currentAdherenceRate === Math.min(...allAdherenceRates);

  const highlights: WeeklySummaryHighlight[] = [];
  if (priorWeeks.length > 0) {
    highlights.push({
      label: `Run training load is ${runTLDelta >= 0 ? "up" : "down"} ${Math.abs(runTLDelta).toFixed(0)}% vs. the ${priorWeeksCount}-week average`,
      magnitude: Math.abs(runTLDelta),
    });
    highlights.push({
      label: `Strength training load is ${strengthTLDelta >= 0 ? "up" : "down"} ${Math.abs(strengthTLDelta).toFixed(0)}% vs. the ${priorWeeksCount}-week average`,
      magnitude: Math.abs(strengthTLDelta),
    });
  }
  if (adherenceDelta != null) {
    highlights.push({
      label: `Adherence this week is ${adherenceDelta >= 0 ? "up" : "down"} ${Math.abs(Math.round(adherenceDelta))} points vs. the recent average${isLowestAdherenceInWindow ? " and is the lowest of the last several weeks" : ""}`,
      magnitude: Math.abs(adherenceDelta) + (isLowestAdherenceInWindow ? 25 : 0),
    });
  }
  highlights.sort((a, b) => b.magnitude - a.magnitude);

  return {
    currentWeek: {
      weekStart,
      runTL: Math.round(currentLoad.runTL),
      strengthTL: Math.round(currentLoad.strengthTL),
      adherenceRate: currentAdherenceRate,
      ctl: latestPoint?.ctl ?? 0,
      atl: latestPoint?.atl ?? 0,
      tsb: latestPoint?.tsb ?? 0,
      bodyWeightTrend: classifyTrend(bodyReadings),
      prCount: prs.length,
      prExerciseNames: Array.from(new Set(prs.map((pr) => pr.exerciseName))),
    },
    priorWeeks,
    highlights,
  };
}
