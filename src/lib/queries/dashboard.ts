import { matchChecklist } from "@/lib/checklist";
import { buildActivityStreak, type CalendarActivity } from "@/lib/calendar";
import { addMuscleTagSets, muscleTagSummaries } from "@/lib/muscle-tags";
import {
  deriveAdherenceWeek,
  getBasePlannerData,
  getPlannedSlotSnapshotsInRange,
  getVisibleStart,
  snapshotsToDatePlans,
} from "@/lib/queries/adherence";
import { getAuthUser, getUserDisplayName, getUserTimeZone, getUserUnits } from "@/lib/queries/profile";
import { getDeloadNotice } from "@/lib/queries/training-advice";
import { computeStrengthBalance, strengthInputsFromExerciseSets, type StrengthBalanceSummary, type StrengthSetDescriptor } from "@/lib/strength-balance";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { createClient } from "@/lib/supabase/server";
import {
  addDateKeyDays,
  dateKeyToLocalDate,
  formatZonedDate,
  monthStartDateKey,
  startOfWeekDateKey,
  zonedDateKey,
  zonedDateTimeToUtc,
} from "@/lib/time-zone";
import { localDateStr } from "@/lib/planner";
import type { Activity, MovementPattern, MuscleGroup, MuscleHeatmapDetails, MuscleTag } from "@/types";

/** Longest streak shown, and so how far back the dashboard reads. Covers every other card too. */
const STREAK_DAYS = 120;
const WEIGHT_HISTORY_DAYS = 30;

type DashboardActivity = Pick<Activity, "id" | "type" | "start_time" | "day_type_id" | "distance">;

interface WeekSet {
  exercise_id: string;
  reps: number;
  weight: number;
  exercise: unknown;
  activities: unknown;
}

interface WeightReading {
  date: string;
  body_weight: number;
}

function normalizeRelation<T>(raw: unknown): T | null {
  if (!raw) return null;
  return (Array.isArray(raw) ? raw[0] : raw) as T;
}

function setLabel(count: number): string {
  return `${count} set${count === 1 ? "" : "s"}`;
}

function weeklyDateLabel(startTime: string, timeZone: string): string {
  return formatZonedDate(startTime, timeZone, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function averageWeight(rows: WeightReading[]): number | null {
  if (rows.length === 0) return null;
  return rows.reduce((sum, row) => sum + row.body_weight, 0) / rows.length;
}

function weeklyStats(weekActivities: DashboardActivity[], sets: WeekSet[], weights: WeightReading[], weekStart: string) {
  const runs = weekActivities.filter((a) => a.type === "run" || a.type === "manual_run");
  const workouts = weekActivities.filter((a) => a.type === "workout");
  const lastWeekStart = addDateKeyDays(weekStart, -7);
  const thisAvg = averageWeight(weights.filter((row) => row.date >= weekStart));
  const lastAvg = averageWeight(weights.filter((row) => row.date >= lastWeekStart && row.date < weekStart));

  return {
    runDistance: runs.reduce((sum, a) => sum + (a.distance ?? 0), 0) / 1000,
    sessionCount: runs.length + workouts.length,
    totalVolume: sets.reduce((sum, s) => sum + s.reps * s.weight, 0),
    weightDelta: thisAvg !== null && lastAvg !== null ? thisAvg - lastAvg : null,
  };
}

function muscleCoverageSummary(sets: WeekSet[], timeZone: string): {
  coverage: Partial<Record<MuscleGroup, number>>;
  details: MuscleHeatmapDetails;
  totalSets: number;
  strengthBalance: StrengthBalanceSummary;
} {
  const coverage: Partial<Record<MuscleGroup, number>> = {};
  const detailBuckets: Partial<Record<MuscleGroup, Map<string, { label: string; count: number; sortTime: number }>>> = {};
  const tagBuckets: Partial<Record<MuscleGroup, Map<MuscleTag, number>>> = {};
  const totalSets = sets.length;
  const balanceRows: StrengthSetDescriptor[] = [];

  for (const set of sets) {
    const exercise = normalizeRelation<{ name: string | null; primary_muscles: MuscleGroup[]; secondary_muscles: MuscleGroup[]; muscle_tags?: string[]; movement_pattern: MovementPattern }>(set.exercise);
    const activity = normalizeRelation<{ start_time: string }>(set.activities);
    if (!exercise) continue;
    balanceRows.push({
      exerciseId: set.exercise_id,
      name: exercise.name,
      movementPattern: exercise.movement_pattern,
      primaryMuscles: exercise.primary_muscles,
      secondaryMuscles: exercise.secondary_muscles,
      muscleTags: exercise.muscle_tags,
    });
    addMuscleTagSets(tagBuckets, exercise.muscle_tags);

    const exerciseName = exercise.name ?? "Unknown exercise";
    const dateLabel = activity?.start_time ? weeklyDateLabel(activity.start_time, timeZone) : "Workout";
    const label = `${dateLabel} - ${exerciseName}`;
    const key = `${activity?.start_time ?? "unknown"}:${exerciseName}`;
    const sortTime = activity?.start_time ? new Date(activity.start_time).getTime() : 0;

    for (const muscle of exercise.primary_muscles ?? []) {
      coverage[muscle] = (coverage[muscle] ?? 0) + 1;

      const bucket = detailBuckets[muscle] ?? new Map<string, { label: string; count: number; sortTime: number }>();
      const item = bucket.get(key) ?? { label, count: 0, sortTime };
      item.count += 1;
      bucket.set(key, item);
      detailBuckets[muscle] = bucket;
    }
  }

  const detailMuscles = new Set<MuscleGroup>([
    ...(Object.keys(detailBuckets) as MuscleGroup[]),
    ...(Object.keys(tagBuckets) as MuscleGroup[]),
  ]);

  const details = Object.fromEntries(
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
    coverage,
    details,
    totalSets,
    strengthBalance: computeStrengthBalance(strengthInputsFromExerciseSets(balanceRows), { scopeLabel: "this week", nudgeLimit: 1 }),
  };
}

/**
 * Everything the dashboard shows. The cards overlap heavily, so each table is read once for the
 * widest range any card needs, and every card is derived from those rows. The deload notice is the
 * exception: it needs totals from the whole history.
 */
export async function getDashboardData() {
  const now = new Date();
  const timeZone = await getUserTimeZone();
  const todayKey = zonedDateKey(now, timeZone);
  const weekStart = startOfWeekDateKey(todayKey);
  const weekEnd = addDateKeyDays(weekStart, 6);
  const monthStart = monthStartDateKey(todayKey);
  const windowStart = addDateKeyDays(todayKey, 1 - STREAK_DAYS);
  const weekStartInstant = zonedDateTimeToUtc(weekStart, timeZone).toISOString();

  const supabase = await createClient();
  const [user, units, displayName, { schedule, dayTypes }, plan, activitiesRes, setsRes, weightsRes, aiSummaryRes, deload] = await Promise.all([
    getAuthUser(),
    getUserUnits(),
    getUserDisplayName(),
    getBasePlannerData(),
    getPlannedSlotSnapshotsInRange(dateKeyToLocalDate(windowStart), dateKeyToLocalDate(todayKey), timeZone),
    fetchAllRows(() =>
      supabase
        .from("activities")
        .select("id, type, start_time, day_type_id, distance")
        .gte("start_time", zonedDateTimeToUtc(windowStart, timeZone).toISOString())
        .order("start_time", { ascending: false })
        .order("id")
    ),
    fetchAllRows(() =>
      supabase
        .from("session_sets")
        .select("exercise_id, reps, weight, exercise:exercises(name, primary_muscles, secondary_muscles, muscle_tags, movement_pattern), activities!inner(start_time)")
        .gte("activities.start_time", weekStartInstant)
        .order("id")
    ),
    supabase
      .from("daily_checkins")
      .select("date, body_weight")
      .gte("date", addDateKeyDays(todayKey, -WEIGHT_HISTORY_DAYS))
      .order("date", { ascending: true }),
    getAuthUser().then((signedIn) =>
      signedIn
        ? supabase
            .from("ai_summaries")
            .select("content, generated_at")
            .eq("user_id", signedIn.id)
            .eq("summary_type", "weekly")
            .eq("subject_id", weekStart)
            .maybeSingle()
        : null
    ),
    getDeloadNotice(),
  ]);

  if (activitiesRes.error) console.error("[query] dashboard activities failed", activitiesRes.error.message);
  if (setsRes.error) console.error("[query] dashboard sets failed", setsRes.error.message);
  if (weightsRes.error) console.error("[query] dashboard weights failed", weightsRes.error.message);
  if (aiSummaryRes?.error) console.error("[query] dashboard AI summary failed", aiSummaryRes.error.message);

  // Date keys compare in the user's time zone, so these cutoffs match the calendar days shown.
  const activities = ((activitiesRes.data ?? []) as DashboardActivity[]).map((activity) => ({
    ...activity,
    date: zonedDateKey(activity.start_time, timeZone),
  }));
  const weekActivities = activities.filter((activity) => activity.date >= weekStart);
  // The planning helpers take full activities but only read the columns selected above.
  const plannedWeekActivities = weekActivities.filter((activity) => activity.date <= weekEnd) as unknown as Activity[];
  const toCalendar = ({ start_time, type, date }: (typeof activities)[number]): CalendarActivity => ({ start_time, type, date });

  const sets = (setsRes.data ?? []) as WeekSet[];
  const bodyWeight = (weightsRes.data ?? []) as WeightReading[];
  const { snapshots, dayTypeMap, overrides } = plan;
  const calendarWeekStart = startOfWeekDateKey(monthStart);

  return {
    timeZone,
    todayKey,
    weekStart,
    units,
    displayName,
    dayTypes,
    bodyWeight,
    weeklyStats: weeklyStats(weekActivities, sets, bodyWeight, weekStart),
    muscleCoverage: muscleCoverageSummary(sets, timeZone),
    streak: buildActivityStreak(
      activities.filter((activity) => activity.date <= todayKey).map(toCalendar),
      snapshotsToDatePlans(snapshots, dayTypeMap),
      dateKeyToLocalDate(todayKey),
      STREAK_DAYS
    ),
    calendar: {
      activities: activities.filter((activity) => activity.date >= monthStart).map(toCalendar),
      datePlans: snapshotsToDatePlans(snapshots.filter((s) => s.week_start >= calendarWeekStart), dayTypeMap),
    },
    checklist: matchChecklist(
      schedule,
      plannedWeekActivities,
      overrides.filter((override) => override.date >= weekStart && override.date <= weekEnd),
      dateKeyToLocalDate(weekStart),
      dayTypeMap,
      timeZone
    ),
    adherence: deriveAdherenceWeek({
      weekStart,
      visibleStart: localDateStr(getVisibleStart("week", user?.created_at, timeZone)),
      snapshots,
      dayTypeMap,
      activities: plannedWeekActivities,
      now,
      timeZone,
    }),
    aiSummary: aiSummaryRes?.data ?? null,
    deload,
  };
}
