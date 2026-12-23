import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { computeE1RM } from "@/lib/e1rm";
import type { CalendarActivity, CalendarDatePlan } from "@/lib/calendar";
import { getUserTimeZone } from "@/lib/queries/profile";
import { getPlannedSlotSnapshotsInRange, getVisibleStart, snapshotsToDatePlans } from "@/lib/queries/adherence";
import { addDateKeyDays, dateKeyToLocalDate, formatZonedDate, startOfWeekDateKey, zonedDateKey, zonedDateTimeToUtc } from "@/lib/time-zone";
import {
  getPreviousStatsRangeBounds,
  getStatsChartBucketDateKey,
  getStatsRangeBounds,
  type StatsRangeBounds,
  type TimeRange,
} from "@/lib/stats-ranges";
import { computeStrengthBalance, strengthInputsFromExerciseSets, type StrengthSetDescriptor } from "@/lib/strength-balance";
import { addMuscleTagSets, muscleTagSummaries } from "@/lib/muscle-tags";
import { buildDailyTrainingLoads, computeATLCTLTSB, type DailyLoad } from "@/lib/training-load";
import { getAdherenceHistory, getCurrentWeekAdherence } from "@/lib/queries/adherence";
import { classifyTrend, type WeightTrend } from "@/lib/body-weight-trend";
import {
  DEFAULT_HR_ZONES,
  DEFAULT_MAX_HEART_RATE,
  maxHeartRateToZones,
  normalizeHRZoneMethod,
  normalizeHRZones,
} from "@/lib/hr-zones";
import { deriveWorkoutPersonalRecords, type WorkoutPersonalRecord, type WorkoutPrSetRow } from "@/lib/workout-prs";
import { normalizePaceZones } from "@/lib/pace-zones";
import type { MovementPattern, MuscleGroup, MuscleHeatmapDetails, MuscleTag } from "@/types";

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

export async function getVolumeOverTime(range: TimeRange) {
  const [supabase, timeZone] = await Promise.all([createClient(), getUserTimeZone()]);
  const bounds = getStatsRangeBounds(range, timeZone);

  const { data, error } = await fetchAllRows(() => {
    const query = supabase
      .from("session_sets")
      .select("reps, weight, activities!inner(start_time, type)")
      .eq("activities.type", "workout")
      .lt("activities.start_time", bounds.endExclusiveInstant)
      .order("id");
    return bounds.startInstant ? query.gte("activities.start_time", bounds.startInstant) : query;
  });
  if (error) console.error("[query] getVolumeOverTime failed", error.message);
  if (!data) return [];

  const volumeByPeriod = emptyVolumeBuckets(range, bounds.startDateKey, bounds.endDateKey);
  let hasVolume = false;

  for (const s of data) {
    const actRaw = s.activities as unknown;
    const act = (Array.isArray(actRaw) ? actRaw[0] : actRaw) as { start_time: string };
    const dateKey = zonedDateKey(act.start_time, timeZone);
    const period = getStatsChartBucketDateKey(range, dateKey, bounds.startDateKey);
    const volume = s.reps * s.weight;
    if (volume > 0) hasVolume = true;
    volumeByPeriod.set(period, (volumeByPeriod.get(period) ?? 0) + volume);
  }

  if (!hasVolume) return [];

  return Array.from(volumeByPeriod.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, volume]) => ({ period, volume: Math.round(volume) }));
}

async function getStatsOverviewSnapshotForBounds(
  bounds: StatsRangeBounds,
  timeZone: string
): Promise<StatsOverviewSnapshot> {
  const supabase = await createClient();

  const [activitiesRes, setsRes, bodyRes] = await Promise.all([
    fetchAllRows(() => {
      const query = supabase
        .from("activities")
        .select("type, start_time, distance, avg_pace, avg_heartrate")
        .in("type", ["workout", "run", "manual_run", "ride"])
        .lt("start_time", bounds.endExclusiveInstant)
        .order("id");
      return bounds.startInstant ? query.gte("start_time", bounds.startInstant) : query;
    }),
    fetchAllRows(() => {
      const query = supabase
        .from("session_sets")
        .select("reps, weight, activities!inner(start_time, type)")
        .eq("activities.type", "workout")
        .lt("activities.start_time", bounds.endExclusiveInstant)
        .order("id");
      return bounds.startInstant ? query.gte("activities.start_time", bounds.startInstant) : query;
    }),
    fetchAllRows(() => {
      const query = supabase
        .from("daily_checkins")
        .select("date, body_weight")
        .lt("date", bounds.endExclusiveDateKey)
        .order("date")
        .order("id");
      return bounds.startDateKey ? query.gte("date", bounds.startDateKey) : query;
    }),
  ]);

  if (activitiesRes.error) console.error("[query] getStatsOverviewSnapshot activities failed", activitiesRes.error.message);
  if (setsRes.error) console.error("[query] getStatsOverviewSnapshot sets failed", setsRes.error.message);
  if (bodyRes.error) console.error("[query] getStatsOverviewSnapshot body failed", bodyRes.error.message);

  const activities = (activitiesRes.data ?? []) as {
    type: string;
    start_time: string;
    distance: number | null;
    avg_pace: number | null;
    avg_heartrate: number | null;
  }[];
  const sets = (setsRes.data ?? []) as { reps: number; weight: number }[];
  const body = bodyRes.data ?? [];
  const runs = activities.filter((activity) => activity.type === "run" || activity.type === "manual_run");
  const heartRateRuns = runs.filter((activity) => activity.avg_heartrate != null);
  const paces = runs.flatMap((activity) => (activity.avg_pace ? [activity.avg_pace] : []));
  const activeDays = new Set(activities.map((activity) => zonedDateKey(activity.start_time, timeZone))).size;
  const firstWeight = body[0]?.body_weight ?? null;
  const lastWeight = body[body.length - 1]?.body_weight ?? null;

  return {
    activeDays,
    totalSessions: activities.length,
    workoutSessions: activities.filter((activity) => activity.type === "workout").length,
    totalSets: sets.length,
    totalVolume: Math.round(sets.reduce((sum, set) => sum + set.reps * set.weight, 0)),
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

export async function getPreviousStatsOverviewSnapshot(range: TimeRange): Promise<StatsOverviewSnapshot | null> {
  const timeZone = await getUserTimeZone();
  const bounds = getPreviousStatsRangeBounds(range, timeZone);
  if (!bounds) return null;
  return getStatsOverviewSnapshotForBounds(bounds, timeZone);
}

export async function getRunningStats(range: TimeRange) {
  const [supabase, timeZone] = await Promise.all([createClient(), getUserTimeZone()]);
  const bounds = getStatsRangeBounds(range, timeZone);

  const { data, error } = await fetchAllRows(() => {
    const query = supabase
      .from("activities")
      .select("id, name, start_time, distance, avg_pace, suffer_score, duration, avg_heartrate, best_efforts")
      .in("type", ["run", "manual_run"])
      .lt("start_time", bounds.endExclusiveInstant)
      .order("start_time")
      .order("id");
    return bounds.startInstant ? query.gte("start_time", bounds.startInstant) : query;
  });
  if (error) console.error("[query] getRunningStats failed", error.message);
  return (data ?? []).map((activity) => ({
    ...activity,
    date: zonedDateKey(activity.start_time, timeZone),
  }));
}

export async function getRunningPredictions() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const cutoff = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString();

  const [activitiesRes, profileRes] = await Promise.all([
    supabase
      .from("activities")
      .select("id, name, start_time, distance, duration, avg_pace, avg_heartrate, max_heartrate, suffer_score, best_efforts")
      .in("type", ["run", "manual_run"])
      .gte("start_time", cutoff)
      .order("start_time"),
    user
      ? supabase
          .from("profiles")
          .select("hr_zones, hr_zone_method, max_heart_rate, strava_hr_zones, pace_zones")
          .eq("id", user.id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (activitiesRes.error) console.error("[query] getRunningPredictions activities failed", activitiesRes.error.message);
  if (profileRes.error) console.error("[query] getRunningPredictions profile failed", profileRes.error.message);

  const customHRZones = normalizeHRZones(profileRes.data?.hr_zones);
  const stravaHRZones = normalizeHRZones(profileRes.data?.strava_hr_zones);
  const maxHRZones = maxHeartRateToZones(profileRes.data?.max_heart_rate ?? DEFAULT_MAX_HEART_RATE) ?? DEFAULT_HR_ZONES;
  const hrZoneMethod = normalizeHRZoneMethod(profileRes.data?.hr_zone_method) ?? (customHRZones ? "custom" : stravaHRZones ? "strava" : "max_hr");
  const activeHRZones = hrZoneMethod === "custom"
    ? customHRZones ?? maxHRZones
    : hrZoneMethod === "strava"
      ? stravaHRZones ?? maxHRZones
      : maxHRZones;

  const paceZones = normalizePaceZones(profileRes.data?.pace_zones);

  const activities = activitiesRes.data ?? [];
  const observedMaxHR = activities.reduce(
    (max, a) => (a.max_heartrate != null && a.max_heartrate > max ? a.max_heartrate : max),
    0
  );
  const profileMaxHR = profileRes.data?.max_heart_rate ?? DEFAULT_MAX_HEART_RATE;
  const maxHeartRate = Math.max(profileMaxHR, observedMaxHR);

  return {
    activities,
    hrZones: activeHRZones,
    paceZones,
    maxHeartRate,
    maxHeartRateSources: {
      profile: profileMaxHR,
      observed: observedMaxHR,
    },
  };
}

export async function getBodyWeightStats(range: TimeRange) {
  const [supabase, timeZone] = await Promise.all([createClient(), getUserTimeZone()]);
  const bounds = getStatsRangeBounds(range, timeZone);

  const { data, error } = await fetchAllRows(() => {
    const query = supabase
      .from("daily_checkins")
      .select("date, body_weight")
      .lt("date", bounds.endExclusiveDateKey)
      .order("date")
      .order("id");
    return bounds.startDateKey ? query.gte("date", bounds.startDateKey) : query;
  });
  if (error) console.error("[query] getBodyWeightStats failed", error.message);
  return data ?? [];
}

async function getE1RMHistory(exerciseId: string, range: TimeRange) {
  const [supabase, timeZone] = await Promise.all([createClient(), getUserTimeZone()]);
  const bounds = getStatsRangeBounds(range, timeZone);

  let query = supabase
    .from("session_sets")
    .select("reps, weight, activities!inner(start_time)")
    .eq("exercise_id", exerciseId)
    .lt("activities.start_time", bounds.endExclusiveInstant)
    .order("activities.start_time");

  if (bounds.startInstant) query = query.gte("activities.start_time", bounds.startInstant);

  const { data, error } = await query;
  if (error) console.error("[query] getE1RMHistory failed", error.message);
  if (!data) return [];

  const sessions = new Map<string, number>();
  for (const s of data) {
    const actRaw = s.activities as unknown;
    const act = (Array.isArray(actRaw) ? actRaw[0] : actRaw) as { start_time: string };
    const day = zonedDateKey(act.start_time, timeZone);
    const e1rm = computeE1RM(s.weight, s.reps);
    sessions.set(day, Math.max(sessions.get(day) ?? 0, e1rm));
  }

  return Array.from(sessions.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, e1rm]) => ({ date, e1rm: Math.round(e1rm * 10) / 10 }));
}

async function getExercisesForDropdown() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("exercises")
    .select("id, name")
    .order("name");
  if (error) console.error("[query] getExercisesForDropdown failed", error.message);
  return data ?? [];
}

export async function getWorkoutPersonalRecords(range: TimeRange): Promise<WorkoutPersonalRecord[]> {
  const [supabase, timeZone] = await Promise.all([createClient(), getUserTimeZone()]);
  const bounds = getStatsRangeBounds(range, timeZone);

  const { data, error } = await fetchAllRows(() =>
    supabase
      .from("session_sets")
      .select("id, exercise_id, set_number, reps, weight, created_at, activities!inner(id, start_time, type), exercises!inner(name)")
      .eq("activities.type", "workout")
      .lt("activities.start_time", bounds.endExclusiveInstant)
      .order("id")
  );

  if (error) {
    console.error("[query] getWorkoutPersonalRecords failed", error.message);
    return [];
  }

  return deriveWorkoutPersonalRecords((data ?? []) as WorkoutPrSetRow[], {
    startInstant: bounds.startInstant,
    endExclusiveInstant: bounds.endExclusiveInstant,
    timeZone,
  });
}

export async function getWorkoutSummary(range: TimeRange) {
  const [supabase, timeZone] = await Promise.all([createClient(), getUserTimeZone()]);
  const bounds = getStatsRangeBounds(range, timeZone);

  const [sessionRes, setsRes] = await Promise.all([
    (() => {
      let q = supabase
        .from("activities")
        .select("id", { count: "exact", head: true })
        .eq("type", "workout")
        .lt("start_time", bounds.endExclusiveInstant);
      if (bounds.startInstant) q = q.gte("start_time", bounds.startInstant);
      return q;
    })(),
    fetchAllRows(() => {
      const query = supabase
        .from("session_sets")
        .select("reps, weight, exercise_id, exercises!inner(name, primary_muscles, secondary_muscles, muscle_tags, movement_pattern), activities!inner(start_time, type)")
        .eq("activities.type", "workout")
        .lt("activities.start_time", bounds.endExclusiveInstant)
        .order("id");
      return bounds.startInstant ? query.gte("activities.start_time", bounds.startInstant) : query;
    }),
  ]);

  if (setsRes.error) console.error("[query] getWorkoutSummary failed", setsRes.error.message);
  const sets = setsRes.data ?? [];

  const exerciseVolume = new Map<string, { name: string; volume: number; sets: number }>();
  const coverage: Partial<Record<MuscleGroup, number>> = {};
  const detailBuckets: Partial<Record<MuscleGroup, Map<string, { label: string; count: number; sortTime: number }>>> = {};
  const tagBuckets: Partial<Record<MuscleGroup, Map<MuscleTag, number>>> = {};
  const balanceRows: StrengthSetDescriptor[] = [];
  let totalSets = 0;
  let totalVolume = 0;

  for (const s of sets) {
    const ex = normalizeRelation<{ name: string; primary_muscles: MuscleGroup[]; secondary_muscles: MuscleGroup[]; muscle_tags?: string[]; movement_pattern: MovementPattern }>(s.exercises);
    const activity = normalizeRelation<{ start_time: string }>(s.activities);
    if (!ex) continue;

    const vol = s.reps * s.weight;
    const existing = exerciseVolume.get(s.exercise_id) ?? { name: ex.name, volume: 0, sets: 0 };
    exerciseVolume.set(s.exercise_id, { name: ex.name, volume: existing.volume + vol, sets: existing.sets + 1 });
    totalSets++;
    totalVolume += vol;
    balanceRows.push({
      exerciseId: s.exercise_id,
      name: ex.name,
      movementPattern: ex.movement_pattern,
      primaryMuscles: ex.primary_muscles,
      secondaryMuscles: ex.secondary_muscles,
      muscleTags: ex.muscle_tags,
    });
    addMuscleTagSets(tagBuckets, ex.muscle_tags);

    const dateLabel = activity?.start_time ? workoutDateLabel(activity.start_time, timeZone) : "Workout";
    const label = `${dateLabel} - ${ex.name}`;
    const key = `${activity?.start_time ?? "unknown"}:${s.exercise_id}`;
    const sortTime = activity?.start_time ? new Date(activity.start_time).getTime() : 0;

    for (const muscle of ex.primary_muscles ?? []) {
      coverage[muscle] = (coverage[muscle] ?? 0) + 1;

      const bucket = detailBuckets[muscle] ?? new Map<string, { label: string; count: number; sortTime: number }>();
      const item = bucket.get(key) ?? { label, count: 0, sortTime };
      item.count += 1;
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
    sessionCount: sessionRes.count ?? 0,
    totalSets,
    totalVolume: Math.round(totalVolume),
    topExercises,
    muscleCoverage: coverage,
    muscleDetails,
    strengthBalance: computeStrengthBalance(strengthInputsFromExerciseSets(balanceRows), { scopeLabel: "this period", nudgeLimit: 1 }),
  };
}

export async function getTrainingLoadHistory(range: TimeRange = "month") {
  const supabase = await createClient();
  const [{ data: { user } }, timeZone] = await Promise.all([supabase.auth.getUser(), getUserTimeZone()]);
  const bounds = getStatsRangeBounds(range, timeZone);

  const [activitiesRes, setsRes, profileRes] = await Promise.all([
    fetchAllRows(() =>
      supabase
        .from("activities")
        .select("type, source, start_time, duration, avg_heartrate, suffer_score")
        .in("type", ["run", "manual_run"])
        .lt("start_time", bounds.endExclusiveInstant)
        .order("start_time")
        .order("id")
    ),
    fetchAllRows(() =>
      supabase
        .from("session_sets")
        .select("reps, weight, rpe, activities!inner(start_time)")
        .eq("activities.type", "workout")
        .lt("activities.start_time", bounds.endExclusiveInstant)
        .order("id")
    ),
    user
      ? supabase
          .from("profiles")
          .select("hr_zones, hr_zone_method, max_heart_rate, strava_hr_zones")
          .eq("id", user.id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (activitiesRes.error) console.error("[query] getTrainingLoadHistory activities failed", activitiesRes.error.message);
  if (setsRes.error) console.error("[query] getTrainingLoadHistory sets failed", setsRes.error.message);
  if (profileRes.error) console.error("[query] getTrainingLoadHistory profile failed", profileRes.error.message);

  const activities = activitiesRes.data ?? [];
  const customHRZones = normalizeHRZones(profileRes.data?.hr_zones);
  const stravaHRZones = normalizeHRZones(profileRes.data?.strava_hr_zones);
  const maxHRZones = maxHeartRateToZones(profileRes.data?.max_heart_rate ?? DEFAULT_MAX_HEART_RATE) ?? DEFAULT_HR_ZONES;
  const hrZoneMethod = normalizeHRZoneMethod(profileRes.data?.hr_zone_method) ?? (customHRZones ? "custom" : stravaHRZones ? "strava" : "max_hr");
  const activeHRZones = hrZoneMethod === "custom"
    ? customHRZones ?? maxHRZones
    : hrZoneMethod === "strava"
      ? stravaHRZones ?? maxHRZones
      : maxHRZones;
  const strengthSets = (setsRes.data ?? []).flatMap((set) => {
    const act = normalizeRelation<{ start_time: string }>(set.activities);
    if (!act) return [];
    return [{
      start_time: act.start_time,
      reps: set.reps,
      weight: set.weight,
      rpe: set.rpe,
    }];
  });
  const dataDateKeys = [
    ...activities.map((activity) => zonedDateKey(activity.start_time, timeZone)),
    ...strengthSets.map((set) => zonedDateKey(set.start_time, timeZone)),
  ].sort();

  if (dataDateKeys.length === 0) return [];

  const firstDataKey = dataDateKeys[0];
  const visibleStartKey = bounds.startDateKey ?? firstDataKey;
  const computeStartKey = firstDataKey < visibleStartKey ? firstDataKey : visibleStartKey;

  const loads = buildDailyTrainingLoads(
    activities,
    strengthSets,
    computeStartKey,
    bounds.endDateKey,
    timeZone,
    activeHRZones
  );

  return computeATLCTLTSB(loads).filter((point) => point.date >= visibleStartKey);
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
  const [supabase, timeZone] = await Promise.all([createClient(), getUserTimeZone()]);
  const { data: { user } } = await supabase.auth.getUser();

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
  const customHRZones = normalizeHRZones(profileRes.data?.hr_zones);
  const stravaHRZones = normalizeHRZones(profileRes.data?.strava_hr_zones);
  const maxHRZones = maxHeartRateToZones(profileRes.data?.max_heart_rate ?? DEFAULT_MAX_HEART_RATE) ?? DEFAULT_HR_ZONES;
  const hrZoneMethod = normalizeHRZoneMethod(profileRes.data?.hr_zone_method) ?? (customHRZones ? "custom" : stravaHRZones ? "strava" : "max_hr");
  const activeHRZones = hrZoneMethod === "custom"
    ? customHRZones ?? maxHRZones
    : hrZoneMethod === "strava"
      ? stravaHRZones ?? maxHRZones
      : maxHRZones;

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

export interface HistoricalPlanCalendarData {
  activities: CalendarActivity[];
  datePlans: CalendarDatePlan[];
  todayKey: string;
}

export async function getHistoricalPlanCalendarData(range: TimeRange): Promise<HistoricalPlanCalendarData> {
  const [supabase, timeZone] = await Promise.all([createClient(), getUserTimeZone()]);
  const bounds = getStatsRangeBounds(range, timeZone);
  const { data: { user } } = await supabase.auth.getUser();
  const visibleStart = getVisibleStart(range, user?.created_at, timeZone);
  const endDate = dateKeyToLocalDate(bounds.endDateKey);

  const [activitiesRes, { snapshots, dayTypeMap }] = await Promise.all([
    fetchAllRows(() => {
      const query = supabase
        .from("activities")
        .select("start_time, type")
        .lt("start_time", bounds.endExclusiveInstant)
        .order("start_time", { ascending: true })
        .order("id");
      return bounds.startDateKey && bounds.startInstant ? query.gte("start_time", bounds.startInstant) : query;
    }),
    getPlannedSlotSnapshotsInRange(visibleStart, endDate, timeZone),
  ]);

  if (activitiesRes.error) console.error("[query] getHistoricalPlanCalendarData activities failed", activitiesRes.error.message);

  return {
    activities: ((activitiesRes.data ?? []) as { start_time: string; type: string }[]).map((activity) => ({
      ...activity,
      date: zonedDateKey(activity.start_time, timeZone),
    })),
    datePlans: snapshotsToDatePlans(snapshots, dayTypeMap),
    todayKey: bounds.endDateKey,
  };
}
