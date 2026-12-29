import type { ExerciseFeel } from "@/lib/exercise-feel";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { getUserTimeZone, getUserUnits } from "@/lib/queries/profile";
import {
  addDateKeyDays,
  dateKeyDayDiff,
  dateKeyToLocalDate,
  startOfWeekDateKey,
  zonedDateKey,
  zonedDateTimeToUtc,
} from "@/lib/time-zone";
import { getWeeklySummaryContext, type WeeklySummaryContext } from "@/lib/queries/stats";
import { computeE1RM } from "@/lib/e1rm";
import { DEFAULT_MAX_HEART_RATE, resolveActiveHRZones, type HRZone } from "@/lib/hr-zones";
import { DEFAULT_PACE_ZONES, normalizePaceZones, type PaceZone } from "@/lib/pace-zones";
import { classifyEffort } from "@/lib/effort-classification";
import {
  computeVDOTTrend,
  estimateVDOT,
  estimateVO2maxFromHR,
  type RacePrediction,
  type VDOTEffort,
  type VO2maxEstimate,
} from "@/lib/vdot";
import {
  computeStrengthBalance,
  strengthInputsFromExerciseSets,
  type StrengthBalanceSummary,
  type StrengthSetDescriptor,
} from "@/lib/strength-balance";
import { deriveAdherence, type AdherenceStatus } from "@/lib/adherence";
import { buildPlannedSlots, WORKOUT_REST_DAY_TYPE } from "@/lib/planner";
import { displayWeightToKg, kgToDisplayWeight } from "@/lib/units";
import type { Activity, BestEffort, DayType, Goal, GoalMetric, ScheduleOverride, Units, WeeklyScheduleRow } from "@/types";

// How far back the coach can see individual sessions. Everything older is still reflected in
// lifetime exercise bests, which are computed over the full history.
const HISTORY_WINDOW_DAYS = 90;
// Only the most recent sessions carry set-by-set detail; older ones are summarized to keep the
// prompt bounded. Both lists still cover the same window.
const DETAILED_WORKOUT_LIMIT = 30;
// Minimum sessions on a lift within the window before we're willing to call a trend direction.
const MIN_TREND_SESSIONS = 4;

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const RACE_LABEL_BY_GOAL_METRIC: Partial<Record<GoalMetric, string>> = {
  "5k_time": "5K",
  "10k_time": "10K",
  half_marathon_time: "Half",
  marathon_time: "Marathon",
};

const EFFORT_NAME_TO_RACE_LABEL: Record<string, string> = {
  "1 mile": "1 Mile",
  "5k": "5K",
  "10k": "10K",
  "Half-Marathon": "Half",
};

// Loose keyword match from a goal's 1RM metric to an exercise name in the athlete's log —
// goals aren't linked to a specific exercise_id, so this is a best-effort match, not exact.
const ONE_RM_GOAL_KEYWORDS: Partial<Record<GoalMetric, string[]>> = {
  bench_1rm: ["bench"],
  squat_1rm: ["squat"],
  deadlift_1rm: ["deadlift"],
  overhead_press_1rm: ["overhead press", "ohp", "shoulder press", "military press"],
};

export interface CoachCardioEntry {
  date: string;
  daysAgo: number;
  type: string;
  name: string | null;
  distanceKm: number | null;
  durationMin: number;
  avgPaceSecPerKm: number | null;
  avgHeartrate: number | null;
  maxHeartrate: number | null;
  elevationGainM: number | null;
  sufferScore: number | null;
  notes: string | null;
}

export interface CoachWorkoutExercise {
  name: string;
  primaryMuscles: string[];
  feel?: ExerciseFeel | null;
  sets: { reps: number; weight: number; rpe: number | null }[];
}

export interface CoachWorkoutEntry {
  date: string;
  daysAgo: number;
  name: string | null;
  dayType: string | null;
  durationMin: number;
  notes: string | null;
  totalSets: number;
  volumeKg: number;
  exercises: CoachWorkoutExercise[];
  /** Set-by-set detail is only kept for the most recent sessions. */
  detailed: boolean;
}

export type ExerciseTrendDirection = "up" | "down" | "flat" | "insufficient";

export interface CoachExerciseBest {
  name: string;
  bestE1RM: number;
  bestWeight: number;
  bestReps: number;
  bestDate: string;
  lastPerformed: string;
  sessionCount: number;
  /** Based only on sessions within the coach's history window, not lifetime. */
  trendDirection: ExerciseTrendDirection;
  trendDeltaE1RM: number | null;
}

export interface CoachScheduleDay {
  day: string;
  dayType: string | null;
}

export interface CoachAdherenceEntry {
  date: string;
  daysAgo: number;
  kind: "workout" | "cardio";
  planned: string;
  status: AdherenceStatus;
  matchedActivityName: string | null;
}

export interface CoachTrainingHistory {
  today: string;
  timeZone: string;
  units: Units;
  windowDays: number;
  cardio: CoachCardioEntry[];
  workouts: CoachWorkoutEntry[];
  bodyWeight: { date: string; weight: number; notes: string | null }[];
  exerciseBests: CoachExerciseBest[];
  schedule: CoachScheduleDay[];
  maxHeartRate: number;
  hrZones: HRZone[];
  paceZones: PaceZone[];
  adherence: CoachAdherenceEntry[];
  strengthBalance: StrengthBalanceSummary | null;
  racePredictions: RacePrediction[];
}

export interface GoalProgressEntry {
  goalId: string;
  title: string;
  metric: GoalMetric | null;
  targetValue: number | null;
  targetUnit: string | null;
  targetDate: string | null;
  daysUntilTarget: number | null;
  currentValueLabel: string | null;
  gapLabel: string | null;
  trackable: boolean;
}

export interface CoachContext {
  goals: Goal[];
  weekly: WeeklySummaryContext;
  history: CoachTrainingHistory;
  goalProgress: GoalProgressEntry[];
}

export async function getActiveGoals(db?: SupabaseClient, userId?: string): Promise<Goal[]> {
  const supabase = db ?? await createClient();
  let query = supabase
    .from("goals")
    .select("*")
    .eq("status", "active")
    .order("target_date", { ascending: true, nullsFirst: false });

  if (userId) query = query.eq("user_id", userId);

  const { data, error } = await query;
  if (error) {
    console.error("[query] getActiveGoals failed", error.message);
    return [];
  }
  return data ?? [];
}

type Relation<T> = T | T[] | null | undefined;

function firstRelation<T>(value: Relation<T>): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function round(value: number, places = 1): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function formatSecondsDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

interface ActivityRow {
  id: string;
  type: string;
  start_time: string;
  name: string | null;
  distance: number | null;
  duration: number;
  avg_pace: number | null;
  avg_heartrate: number | null;
  max_heartrate: number | null;
  elevation_gain: number | null;
  suffer_score: number | null;
  notes: string | null;
  day_type_id: string | null;
  best_efforts: BestEffort[] | null;
}

interface SetRow {
  activity_id: string;
  exercise_id: string;
  set_number: number;
  reps: number;
  weight: number;
  rpe: number | null;
  feel: ExerciseFeel | null;
  exercises?: Relation<{
    name: string;
    primary_muscles: string[] | null;
    secondary_muscles: string[] | null;
    muscle_tags: string[] | null;
    movement_pattern: string | null;
  }>;
}

interface LifetimeSetRow {
  reps: number;
  weight: number;
  exercises?: Relation<{ name: string }>;
  activities?: Relation<{ start_time: string }>;
}

// Every raw session the coach is allowed to see, plus lifetime strength bests. Kept separate
// from the pre-aggregated weekly summary so the coach can answer questions about a specific
// day ("how was Tuesday's run?") instead of only week-level trends.
export async function getCoachTrainingHistory(
  supabase: SupabaseClient,
  userId: string,
  timeZone: string,
  units: Units
): Promise<CoachTrainingHistory> {
  const todayKey = zonedDateKey(new Date(), timeZone);
  const windowStartKey = addDateKeyDays(todayKey, -HISTORY_WINDOW_DAYS);
  const windowStartInstant = zonedDateTimeToUtc(windowStartKey, timeZone).toISOString();

  const [
    activitiesRes,
    checkinsRes,
    scheduleRes,
    lifetimeSetsRes,
    dayTypesRes,
    profileRes,
    fullScheduleRes,
    overridesRes,
  ] = await Promise.all([
    supabase
      .from("activities")
      .select("id, type, start_time, name, distance, duration, avg_pace, avg_heartrate, max_heartrate, elevation_gain, suffer_score, notes, day_type_id, best_efforts")
      .eq("user_id", userId)
      .gte("start_time", windowStartInstant)
      .order("start_time", { ascending: false }),
    supabase
      .from("daily_checkins")
      .select("date, body_weight, notes")
      .eq("user_id", userId)
      .gte("date", windowStartKey)
      .order("date", { ascending: false }),
    // Not embedding day_types here: PostgREST finds more than one relationship between the two
    // tables, so the name is resolved through the day_types lookup fetched alongside this.
    supabase
      .from("weekly_schedule")
      .select("day_of_week, active, day_type_id")
      .eq("user_id", userId)
      .order("day_of_week"),
    fetchAllRows(() =>
      supabase
        .from("session_sets")
        .select("reps, weight, exercises!inner(name), activities!inner(start_time, type, user_id)")
        .eq("activities.user_id", userId)
        .eq("activities.type", "workout")
        .order("id")
    ),
    supabase.from("day_types").select("*"),
    supabase
      .from("profiles")
      .select("hr_zones, hr_zone_method, max_heart_rate, strava_hr_zones, pace_zones")
      .eq("id", userId)
      .maybeSingle(),
    // Full recurring schedule (workout + cardio slots) for the planned-vs-actual breakdown —
    // separate from the simple `scheduleRes` listing above, which only needs workout day names.
    supabase
      .from("weekly_schedule")
      .select("id, day_of_week, day_type_id, cardio_day_type_id, active")
      .eq("user_id", userId)
      .eq("active", true),
    supabase
      .from("schedule_overrides")
      .select("id, user_id, date, slot, day_type_id")
      .eq("user_id", userId)
      .gte("date", windowStartKey)
      .lte("date", todayKey),
  ]);

  for (const [label, res] of [
    ["activities", activitiesRes],
    ["checkins", checkinsRes],
    ["schedule", scheduleRes],
    ["lifetime sets", lifetimeSetsRes],
    ["day types", dayTypesRes],
    ["profile", profileRes],
    ["full schedule", fullScheduleRes],
    ["overrides", overridesRes],
  ] as const) {
    if (res.error) console.error(`[query] getCoachTrainingHistory ${label} failed`, res.error.message);
  }

  const hrZones = resolveActiveHRZones(profileRes.data);
  const maxHeartRate = profileRes.data?.max_heart_rate ?? DEFAULT_MAX_HEART_RATE;
  const paceZones = normalizePaceZones(profileRes.data?.pace_zones) ?? DEFAULT_PACE_ZONES;

  const activities = (activitiesRes.data ?? []) as ActivityRow[];
  const workoutActivities = activities.filter((a) => a.type === "workout");

  const { data: setRows, error: setsError } = workoutActivities.length > 0
    ? await fetchAllRows(() =>
        supabase
          .from("session_sets")
          .select("activity_id, exercise_id, set_number, reps, weight, rpe, feel, exercises(name, primary_muscles, secondary_muscles, muscle_tags, movement_pattern)")
          .in("activity_id", workoutActivities.map((a) => a.id))
          .order("set_number")
          .order("id")
      )
    : { data: [] as SetRow[], error: null };
  if (setsError) console.error("[query] getCoachTrainingHistory session sets failed", setsError.message);

  const setsByActivity = new Map<string, SetRow[]>();
  for (const row of (setRows ?? []) as SetRow[]) {
    const list = setsByActivity.get(row.activity_id);
    if (list) list.push(row);
    else setsByActivity.set(row.activity_id, [row]);
  }

  const dayTypes = (dayTypesRes.data ?? []) as DayType[];
  const dayTypeNames = new Map<string, string>(dayTypes.map((row) => [row.id, row.name]));
  const dayTypeMap = new Map<string, DayType>(dayTypes.map((row) => [row.id, row]));

  const cardio: CoachCardioEntry[] = activities
    .filter((a) => a.type !== "workout")
    .map((a) => {
      const date = zonedDateKey(a.start_time, timeZone);
      return {
        date,
        daysAgo: dateKeyDayDiff(date, todayKey),
        type: a.type,
        name: a.name,
        distanceKm: a.distance != null ? round(a.distance / 1000, 2) : null,
        durationMin: Math.round(a.duration / 60),
        avgPaceSecPerKm: a.avg_pace,
        avgHeartrate: a.avg_heartrate != null ? Math.round(a.avg_heartrate) : null,
        maxHeartrate: a.max_heartrate != null ? Math.round(a.max_heartrate) : null,
        elevationGainM: a.elevation_gain,
        sufferScore: a.suffer_score,
        notes: a.notes,
      };
    });

  const activityDateById = new Map<string, string>();
  const balanceRows: StrengthSetDescriptor[] = [];
  // exercise name -> date -> best e1RM that day, used for the within-window trend below.
  const e1rmByExerciseAndDate = new Map<string, Map<string, number>>();

  const workouts: CoachWorkoutEntry[] = workoutActivities.map((a, index) => {
    const date = zonedDateKey(a.start_time, timeZone);
    activityDateById.set(a.id, date);
    const rows = setsByActivity.get(a.id) ?? [];

    const byExercise = new Map<string, CoachWorkoutExercise>();
    let volumeKg = 0;
    for (const row of rows) {
      const exercise = firstRelation(row.exercises);
      const key = row.exercise_id;
      const entry = byExercise.get(key) ?? {
        name: exercise?.name ?? "Unknown exercise",
        primaryMuscles: exercise?.primary_muscles ?? [],
        feel: row.feel,
        sets: [],
      };
      entry.sets.push({ reps: row.reps, weight: row.weight, rpe: row.rpe });
      byExercise.set(key, entry);
      volumeKg += row.reps * row.weight;

      balanceRows.push({
        exerciseId: row.exercise_id,
        name: exercise?.name ?? null,
        movementPattern: (exercise?.movement_pattern ?? "other") as StrengthSetDescriptor["movementPattern"],
        primaryMuscles: (exercise?.primary_muscles ?? []) as StrengthSetDescriptor["primaryMuscles"],
        secondaryMuscles: (exercise?.secondary_muscles ?? []) as StrengthSetDescriptor["secondaryMuscles"],
        muscleTags: exercise?.muscle_tags ?? [],
      });

      if (exercise?.name) {
        const e1rm = computeE1RM(row.weight, row.reps);
        const byDate = e1rmByExerciseAndDate.get(exercise.name) ?? new Map<string, number>();
        byDate.set(date, Math.max(byDate.get(date) ?? 0, e1rm));
        e1rmByExerciseAndDate.set(exercise.name, byDate);
      }
    }

    return {
      date,
      daysAgo: dateKeyDayDiff(date, todayKey),
      name: a.name,
      dayType: a.day_type_id ? dayTypeNames.get(a.day_type_id) ?? null : null,
      durationMin: Math.round(a.duration / 60),
      notes: a.notes,
      totalSets: rows.length,
      volumeKg: Math.round(volumeKg),
      exercises: Array.from(byExercise.values()),
      detailed: index < DETAILED_WORKOUT_LIMIT,
    };
  });

  const strengthBalance = balanceRows.length > 0
    ? computeStrengthBalance(strengthInputsFromExerciseSets(balanceRows), { scopeLabel: `last ${HISTORY_WINDOW_DAYS} days` })
    : null;

  // Within-window trend per lift: average of the earliest 3 sessions vs. the latest 3.
  function trendFor(exerciseName: string): { direction: ExerciseTrendDirection; delta: number | null } {
    const byDate = e1rmByExerciseAndDate.get(exerciseName);
    if (!byDate) return { direction: "insufficient", delta: null };
    const points = Array.from(byDate.entries()).sort(([a], [b]) => a.localeCompare(b));
    if (points.length < MIN_TREND_SESSIONS) return { direction: "insufficient", delta: null };

    const sliceSize = Math.min(3, Math.floor(points.length / 2));
    const early = points.slice(0, sliceSize).map(([, v]) => v);
    const late = points.slice(-sliceSize).map(([, v]) => v);
    const earlyAvg = early.reduce((s, v) => s + v, 0) / early.length;
    const lateAvg = late.reduce((s, v) => s + v, 0) / late.length;
    const delta = round(lateAvg - earlyAvg);

    if (Math.abs(delta) < 1) return { direction: "flat", delta };
    return { direction: delta > 0 ? "up" : "down", delta };
  }

  const bestsByExercise = new Map<string, CoachExerciseBest & { sessionDates: Set<string> }>();
  for (const row of (lifetimeSetsRes.data ?? []) as unknown as LifetimeSetRow[]) {
    const name = firstRelation(row.exercises)?.name;
    const startTime = firstRelation(row.activities)?.start_time;
    if (!name || !startTime) continue;

    const date = zonedDateKey(startTime, timeZone);
    const e1rm = computeE1RM(row.weight, row.reps);
    const existing = bestsByExercise.get(name);

    if (!existing) {
      bestsByExercise.set(name, {
        name,
        bestE1RM: round(e1rm),
        bestWeight: row.weight,
        bestReps: row.reps,
        bestDate: date,
        lastPerformed: date,
        sessionCount: 0,
        sessionDates: new Set([date]),
        trendDirection: "insufficient",
        trendDeltaE1RM: null,
      });
      continue;
    }

    if (e1rm > existing.bestE1RM) {
      existing.bestE1RM = round(e1rm);
      existing.bestWeight = row.weight;
      existing.bestReps = row.reps;
      existing.bestDate = date;
    }
    if (date > existing.lastPerformed) existing.lastPerformed = date;
    existing.sessionDates.add(date);
  }

  const exerciseBests: CoachExerciseBest[] = Array.from(bestsByExercise.values())
    .map(({ sessionDates, ...best }) => {
      const trend = trendFor(best.name);
      return { ...best, sessionCount: sessionDates.size, trendDirection: trend.direction, trendDeltaE1RM: trend.delta };
    })
    .sort((a, b) => b.lastPerformed.localeCompare(a.lastPerformed));

  const scheduleByDay = new Map<number, string | null>();
  for (const row of scheduleRes.data ?? []) {
    if (row.active === false) continue;
    const dayTypeId = row.day_type_id as string | null;
    scheduleByDay.set(row.day_of_week as number, dayTypeId ? dayTypeNames.get(dayTypeId) ?? null : null);
  }
  const schedule: CoachScheduleDay[] = DAY_NAMES.map((day, isoDay) => ({
    day,
    dayType: scheduleByDay.get(isoDay) ?? null,
  }));

  const bodyWeight = (checkinsRes.data ?? [])
    .filter((row): row is { date: string; body_weight: number; notes: string | null } => row.body_weight != null)
    .map((row) => ({ date: row.date, weight: row.body_weight, notes: row.notes }));

  // Planned-vs-actual detail, computed with the same buildPlannedSlots + deriveAdherence
  // primitives the Adherence/Checklist UI uses (src/lib/planner.ts, src/lib/adherence.ts) —
  // run directly against this window's schedule/overrides/activities rather than going through
  // the cookie-session-scoped getAdherenceHistory, so this also works from an admin/cron context.
  const fullSchedule = (fullScheduleRes.data ?? []) as WeeklyScheduleRow[];
  const overrides = (overridesRes.data ?? []) as ScheduleOverride[];
  const adherence: CoachAdherenceEntry[] = [];
  if (fullSchedule.length > 0) {
    const scheduleWithDayTypes: WeeklyScheduleRow[] = fullSchedule.map((row) => ({
      ...row,
      day_type: row.day_type_id ? dayTypeMap.get(row.day_type_id) : undefined,
      cardio_day_type: row.cardio_day_type_id ? dayTypeMap.get(row.cardio_day_type_id) : undefined,
    }));

    let weekStartKey = startOfWeekDateKey(windowStartKey);
    const activitiesForAdherence = activities as unknown as Activity[];
    while (weekStartKey <= todayKey) {
      const weekStartDate = dateKeyToLocalDate(weekStartKey);
      const slots = buildPlannedSlots(scheduleWithDayTypes, overrides, weekStartDate, dayTypeMap);
      const weekAdherence = deriveAdherence(slots, activitiesForAdherence, dateKeyToLocalDate(todayKey), timeZone);

      for (const { slot, matched, status } of weekAdherence.slots) {
        if (slot.date > todayKey || slot.date < windowStartKey) continue;
        if (slot.planned.id === WORKOUT_REST_DAY_TYPE.id && status === "pending") continue;
        adherence.push({
          date: slot.date,
          daysAgo: dateKeyDayDiff(slot.date, todayKey),
          kind: slot.kind,
          planned: slot.planned.name,
          status,
          matchedActivityName: matched?.name ?? null,
        });
      }

      weekStartKey = addDateKeyDays(weekStartKey, 7);
    }
    adherence.sort((a, b) => a.date.localeCompare(b.date));
  }

  // Race-time predictions from VDOT, mirroring RunningPredictions.tsx's client-side computation
  // (src/components/stats/tabs/RunningPredictions.tsx:88-132) but run here server-side against
  // the same window of cardio activities already fetched above.
  const runActivities = activities.filter((a) => a.type === "run" || a.type === "manual_run");
  const efforts: VDOTEffort[] = [];
  const vo2maxEstimates: VO2maxEstimate[] = [];
  const prFloors = new Map<string, number>();

  for (const activity of runActivities) {
    const classification = classifyEffort(activity, hrZones, paceZones);

    for (const effort of activity.best_efforts ?? []) {
      if (effort.pr_rank !== 1) continue;
      const raceLabel = EFFORT_NAME_TO_RACE_LABEL[effort.name];
      if (!raceLabel) continue;
      const existing = prFloors.get(raceLabel);
      if (!existing || effort.elapsed_time < existing) prFloors.set(raceLabel, effort.elapsed_time);
    }

    let bestVdot: number | null = null;
    let bestLabel = "";
    for (const effort of activity.best_efforts ?? []) {
      if (effort.distance < 1500 || effort.elapsed_time < 300) continue;
      const v = estimateVDOT(effort.distance, effort.elapsed_time);
      if (v && (!bestVdot || v > bestVdot)) {
        bestVdot = v;
        bestLabel = `${effort.name} ${formatSecondsDuration(effort.elapsed_time)}`;
      }
    }
    if (!bestVdot && activity.distance && activity.duration) {
      bestVdot = estimateVDOT(activity.distance, activity.duration);
      if (bestVdot) bestLabel = activity.name ?? "Run";
    }

    if (bestVdot) {
      efforts.push({
        vdot: bestVdot,
        weight: classification.vdotWeight,
        date: activity.start_time,
        activityId: activity.id,
        distanceMeters: activity.distance ?? 0,
        tier: classification.tier,
        effortLabel: bestLabel,
      });
    }

    if (activity.avg_heartrate && activity.distance && activity.duration) {
      const vo2max = estimateVO2maxFromHR(activity.avg_heartrate, maxHeartRate, activity.distance, activity.duration);
      if (vo2max) {
        vo2maxEstimates.push({ vo2max, date: activity.start_time, activityId: activity.id, weight: classification.vdotWeight });
      }
    }
  }

  const vdotTrend = computeVDOTTrend(efforts, prFloors, vo2maxEstimates);
  const racePredictions = vdotTrend.current != null ? vdotTrend.predictions : [];

  return {
    today: todayKey,
    timeZone,
    units,
    windowDays: HISTORY_WINDOW_DAYS,
    cardio,
    workouts,
    bodyWeight,
    exerciseBests,
    schedule,
    maxHeartRate,
    hrZones,
    paceZones,
    adherence,
    strengthBalance,
    racePredictions,
  };
}

function parseWeightTargetToKg(targetValue: number, targetUnit: string | null): number {
  const unit = (targetUnit ?? "").toLowerCase();
  return unit.includes("lb") ? displayWeightToKg(targetValue, "imperial") : targetValue;
}

// Free-text unit on a goal isn't guaranteed to be parseable (e.g. "min" vs "sec" vs blank) —
// returns null when we can't confidently convert, so callers can fall back to stating the raw
// target instead of a possibly-wrong computed gap.
function parseTimeTargetToSeconds(targetValue: number, targetUnit: string | null): number | null {
  const unit = (targetUnit ?? "").toLowerCase().trim();
  if (unit.startsWith("h")) return targetValue * 3600;
  if (unit.startsWith("m")) return targetValue * 60;
  if (unit.startsWith("s")) return targetValue;
  return null;
}

function formatWeightKg(kg: number, units: Units): string {
  return `${kgToDisplayWeight(kg, units) % 1 === 0 ? kgToDisplayWeight(kg, units) : round(kgToDisplayWeight(kg, units))} ${units === "imperial" ? "lbs" : "kg"}`;
}

// Computes, per active goal, the current value and gap-to-target using data the app already
// derives elsewhere (VDOT race predictions, lifetime e1RM bests, body weight log) — precomputed
// here rather than left for the model to work out, since goal-metric units on the free-text
// `target_unit` column aren't guaranteed to parse cleanly.
export function computeGoalProgress(goals: Goal[], history: CoachTrainingHistory): GoalProgressEntry[] {
  return goals.map((goal) => {
    const daysUntilTarget = goal.target_date ? dateKeyDayDiff(history.today, goal.target_date) : null;
    const base = {
      goalId: goal.id,
      title: goal.title,
      metric: goal.metric,
      targetValue: goal.target_value,
      targetUnit: goal.target_unit,
      targetDate: goal.target_date,
      daysUntilTarget,
    };

    if (goal.metric && RACE_LABEL_BY_GOAL_METRIC[goal.metric]) {
      const label = RACE_LABEL_BY_GOAL_METRIC[goal.metric]!;
      const prediction = history.racePredictions.find((p) => p.label === label && p.predictedSeconds > 0);
      if (!prediction) {
        return { ...base, currentValueLabel: null, gapLabel: null, trackable: false };
      }
      const currentValueLabel = `${formatSecondsDuration(prediction.predictedSeconds)} (${prediction.confidence} confidence)`;
      const targetSeconds = goal.target_value != null ? parseTimeTargetToSeconds(goal.target_value, goal.target_unit) : null;
      const gapLabel = targetSeconds != null
        ? prediction.predictedSeconds <= targetSeconds
          ? `${formatSecondsDuration(targetSeconds - prediction.predictedSeconds)} ahead of target`
          : `${formatSecondsDuration(prediction.predictedSeconds - targetSeconds)} slower than target`
        : null;
      return { ...base, currentValueLabel, gapLabel, trackable: true };
    }

    if (goal.metric && ONE_RM_GOAL_KEYWORDS[goal.metric]) {
      const keywords = ONE_RM_GOAL_KEYWORDS[goal.metric]!;
      const match = history.exerciseBests.find((best) =>
        keywords.some((kw) => best.name.toLowerCase().includes(kw))
      );
      if (!match) return { ...base, currentValueLabel: null, gapLabel: null, trackable: false };

      const currentValueLabel = `${formatWeightKg(match.bestE1RM, history.units)} e1RM (${match.name}, ${match.bestDate})`;
      const targetKg = goal.target_value != null ? parseWeightTargetToKg(goal.target_value, goal.target_unit) : null;
      const gapLabel = targetKg != null
        ? match.bestE1RM >= targetKg
          ? `at or above target`
          : `${formatWeightKg(targetKg - match.bestE1RM, history.units)} to go`
        : null;
      return { ...base, currentValueLabel, gapLabel, trackable: true };
    }

    if (goal.metric === "body_weight") {
      const latest = history.bodyWeight[0] ?? null;
      if (!latest) return { ...base, currentValueLabel: null, gapLabel: null, trackable: false };

      const currentValueLabel = `${formatWeightKg(latest.weight, history.units)} (${latest.date})`;
      const targetKg = goal.target_value != null ? parseWeightTargetToKg(goal.target_value, goal.target_unit) : null;
      const gapLabel = targetKg != null
        ? `${formatWeightKg(Math.abs(latest.weight - targetKg), history.units)} ${latest.weight > targetKg ? "above" : "below"} target`
        : null;
      return { ...base, currentValueLabel, gapLabel, trackable: true };
    }

    return { ...base, currentValueLabel: null, gapLabel: null, trackable: false };
  });
}

// Assembles the context the coach chat reasons over: active goals, the pre-aggregated weekly
// numbers (load, adherence, body weight, PRs) shared with the weekly AI summary, the raw
// session history behind them, and per-goal progress computed from that history.
export async function getCoachContext(db?: SupabaseClient, userId?: string): Promise<CoachContext> {
  const supabase = db ?? await createClient();
  const [timeZone, units] = await Promise.all([getUserTimeZone(), getUserUnits()]);
  const weekStart = startOfWeekDateKey(zonedDateKey(new Date(), timeZone));

  const resolvedUserId = userId ?? (await supabase.auth.getUser()).data.user?.id ?? null;

  const [goals, weekly, history] = await Promise.all([
    getActiveGoals(supabase, userId),
    getWeeklySummaryContext(weekStart),
    resolvedUserId
      ? getCoachTrainingHistory(supabase, resolvedUserId, timeZone, units)
      : Promise.resolve<CoachTrainingHistory>({
          today: zonedDateKey(new Date(), timeZone),
          timeZone,
          units,
          windowDays: HISTORY_WINDOW_DAYS,
          cardio: [],
          workouts: [],
          bodyWeight: [],
          exerciseBests: [],
          schedule: [],
          maxHeartRate: DEFAULT_MAX_HEART_RATE,
          hrZones: resolveActiveHRZones(null),
          paceZones: DEFAULT_PACE_ZONES,
          adherence: [],
          strengthBalance: null,
          racePredictions: [],
        }),
  ]);

  return { goals, weekly, history, goalProgress: computeGoalProgress(goals, history) };
}
