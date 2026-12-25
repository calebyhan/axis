import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { buildPlannedSlots, localDateStr, startOfWeek, WORKOUT_REST_DAY_TYPE, type PlannedSlot } from "@/lib/planner";
import { deriveAdherence, type AdherenceWeek } from "@/lib/adherence";
import { getAuthUser, getUserTimeZone } from "@/lib/queries/profile";
import { addDateKeyDays, dateKeyToLocalDate, startOfWeekDateKey, zonedDateKey, zonedDateTimeToUtc } from "@/lib/time-zone";
import { getStatsRangeBounds, type TimeRange } from "@/lib/stats-ranges";
import type { CalendarDatePlan } from "@/lib/calendar";
import type { Activity, DayType, PlannedSlotSnapshot, ScheduleOverride, WeeklyScheduleRow } from "@/types";

function getRangeStart(range: TimeRange, timeZone: string): Date | null {
  const startDateKey = getStatsRangeBounds(range, timeZone).startDateKey;
  return startDateKey ? dateKeyToLocalDate(startDateKey) : null;
}

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function accountCreatedStart(createdAt: string | undefined, timeZone: string): Date | null {
  if (!createdAt) return null;
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) return null;
  return startOfDay(dateKeyToLocalDate(zonedDateKey(created, timeZone)));
}

export function getVisibleStart(range: TimeRange, userCreatedAt: string | undefined, timeZone: string): Date {
  const rangeStart = getRangeStart(range, timeZone);
  const createdStart = accountCreatedStart(userCreatedAt, timeZone);
  if (rangeStart && createdStart) return createdStart > rangeStart ? createdStart : rangeStart;
  if (rangeStart) return rangeStart;
  if (createdStart) return createdStart;
  return dateKeyToLocalDate(getStatsRangeBounds(range, timeZone).endDateKey);
}

function weekStartsBetween(start: Date, end: Date): Date[] {
  const weeks: Date[] = [];
  const cursor = startOfWeek(start);
  const final = startOfWeek(end);
  while (cursor <= final) {
    weeks.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + 7);
  }
  return weeks;
}

function firstRelation<T>(value: T | T[] | null | undefined): T | undefined {
  if (Array.isArray(value)) return value[0];
  return value ?? undefined;
}

function normalizeScheduleRows(rows: unknown): WeeklyScheduleRow[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    const raw = row as WeeklyScheduleRow & {
      day_type?: DayType | DayType[] | null;
      cardio_day_type?: DayType | DayType[] | null;
    };
    return {
      ...raw,
      day_type: firstRelation(raw.day_type),
      cardio_day_type: firstRelation(raw.cardio_day_type),
    };
  });
}

export const getBasePlannerData = cache(async function getBasePlannerData() {
  const supabase = await createClient();
  const [scheduleRes, dayTypesRes] = await Promise.all([
    supabase
      .from("weekly_schedule")
      .select("*, day_type:day_types!weekly_schedule_day_type_id_fkey(*), cardio_day_type:day_types!weekly_schedule_cardio_day_type_id_fkey(*)")
      .eq("active", true),
    supabase.from("day_types").select("*").order("name"),
  ]);

  if (scheduleRes.error) console.error("[query] adherence schedule failed", scheduleRes.error.message);
  if (dayTypesRes.error) console.error("[query] adherence day types failed", dayTypesRes.error.message);

  const dayTypes = (dayTypesRes.data ?? []) as DayType[];
  return {
    schedule: normalizeScheduleRows(scheduleRes.data),
    dayTypes,
    dayTypeMap: new Map(dayTypes.map((dayType) => [dayType.id, dayType])),
  };
});

function snapshotToPlannedSlot(snapshot: PlannedSlotSnapshot, dayTypeMap: Map<string, DayType>): PlannedSlot | null {
  const planned =
    snapshot.planned_day_type_id
      ? dayTypeMap.get(snapshot.planned_day_type_id)
      : snapshot.slot === "workout"
      ? WORKOUT_REST_DAY_TYPE
      : null;
  if (!planned) return null;

  const effective =
    snapshot.is_skipped
      ? null
      : snapshot.effective_day_type_id
      ? dayTypeMap.get(snapshot.effective_day_type_id) ?? null
      : snapshot.slot === "workout" && planned.id === WORKOUT_REST_DAY_TYPE.id
      ? WORKOUT_REST_DAY_TYPE
      : null;

  return {
    id: `${snapshot.slot}:${snapshot.id}`,
    scheduleId: snapshot.id,
    dayOfWeek: snapshot.day_of_week,
    date: snapshot.date,
    kind: snapshot.slot,
    planned,
    effective,
    isOverridden: snapshot.is_overridden,
  };
}

function plannedSlotToSnapshotInsert(slot: PlannedSlot, userId: string, weekStart: string) {
  return {
    user_id: userId,
    week_start: weekStart,
    date: slot.date,
    day_of_week: slot.dayOfWeek,
    slot: slot.kind,
    planned_day_type_id: slot.planned.id === WORKOUT_REST_DAY_TYPE.id ? null : slot.planned.id,
    effective_day_type_id: slot.effective && slot.effective.id !== WORKOUT_REST_DAY_TYPE.id ? slot.effective.id : null,
    is_overridden: slot.isOverridden,
    is_skipped: slot.effective === null,
  };
}

// Fetches (and lazily backfills) frozen per-date planned_slots snapshots for every week touching
// [start, end], plus the schedule overrides for those weeks. Past weeks are backfilled once from
// whatever the weekly schedule is at first-view time and never regenerated, so later schedule edits
// don't retroactively change history. Schedule and override edits delete the affected current and
// future rows, and the next read here fills them back in.
export async function getPlannedSlotSnapshotsInRange(
  start: Date,
  end: Date,
  timeZone: string
): Promise<{ snapshots: PlannedSlotSnapshot[]; dayTypeMap: Map<string, DayType>; overrides: ScheduleOverride[] }> {
  const weekStarts = weekStartsBetween(start, end);
  if (weekStarts.length === 0) {
    return { snapshots: [], dayTypeMap: (await getBasePlannerData()).dayTypeMap, overrides: [] };
  }

  const firstWeekStart = localDateStr(weekStarts[0]);
  const lastWeekStart = localDateStr(weekStarts[weekStarts.length - 1]);
  const supabase = await createClient();
  // React answers a repeated identical read from memory while rendering a page, which would hide the
  // rows added below. Requests with a signal are left alone.
  const readSnapshots = () => fetchAllRows(() =>
    supabase
      .from("planned_slots")
      .select("*")
      .gte("week_start", firstWeekStart)
      .lte("week_start", lastWeekStart)
      .order("id")
      .abortSignal(new AbortController().signal)
  );

  const [user, { schedule, dayTypeMap }, existingRes, overridesRes] = await Promise.all([
    getAuthUser(),
    getBasePlannerData(),
    readSnapshots(),
    fetchAllRows(() =>
      supabase
        .from("schedule_overrides")
        .select("*")
        .gte("date", firstWeekStart)
        .lte("date", addDateKeyDays(lastWeekStart, 6))
        .order("id")
    ),
  ]);
  if (!user) return { snapshots: [], dayTypeMap: new Map(), overrides: [] };

  if (existingRes.error) console.error("[query] planned slot snapshots failed", existingRes.error.message);
  if (overridesRes.error) console.error("[query] planned slot override fetch failed", overridesRes.error.message);

  const existing = (existingRes.data ?? []) as PlannedSlotSnapshot[];
  const overrides = (overridesRes.data ?? []) as ScheduleOverride[];
  // Snapshots are permanent for past weeks, so never write them from a read that failed.
  if (existingRes.error || overridesRes.error) return { snapshots: existing, dayTypeMap, overrides };

  const currentWeekStart = startOfWeekDateKey(zonedDateKey(new Date(), timeZone));
  const existingWeeks = new Set(existing.map((row) => row.week_start));
  const existingSlots = new Set(existing.map((row) => `${row.date}:${row.slot}`));
  const missing = weekStarts.flatMap((weekStart) => {
    const weekStartStr = localDateStr(weekStart);
    if (weekStartStr < currentWeekStart && existingWeeks.has(weekStartStr)) return [];
    return buildPlannedSlots(schedule, overrides, weekStart, dayTypeMap)
      .filter((slot) => !existingSlots.has(`${slot.date}:${slot.kind}`))
      .map((slot) => plannedSlotToSnapshotInsert(slot, user.id, weekStartStr));
  });
  if (missing.length === 0) return { snapshots: existing, dayTypeMap, overrides };

  const { error: insertError } = await supabase
    .from("planned_slots")
    .upsert(missing, { onConflict: "user_id,date,slot", ignoreDuplicates: true });
  if (insertError) console.error("[query] planned slot snapshot insert failed", insertError.message);

  // Read back rather than merging locally: another request may have filled some of these first.
  const refreshed = await readSnapshots();
  if (refreshed.error) console.error("[query] planned slot snapshot refresh failed", refreshed.error.message);

  return {
    snapshots: (refreshed.data ?? existing) as PlannedSlotSnapshot[],
    dayTypeMap,
    overrides,
  };
}

function isSlotSatisfiedByRest(snapshot: PlannedSlotSnapshot, dayTypeMap: Map<string, DayType>): boolean {
  if (snapshot.is_skipped) return true;
  if (!snapshot.effective_day_type_id) return true;
  return dayTypeMap.get(snapshot.effective_day_type_id)?.name === "Rest";
}

export function snapshotsToDatePlans(
  snapshots: PlannedSlotSnapshot[],
  dayTypeMap: Map<string, DayType>
): CalendarDatePlan[] {
  const byDate = new Map<string, { workout?: PlannedSlotSnapshot; cardio?: PlannedSlotSnapshot }>();
  for (const snapshot of snapshots) {
    const entry = byDate.get(snapshot.date) ?? {};
    entry[snapshot.slot] = snapshot;
    byDate.set(snapshot.date, entry);
  }

  return Array.from(byDate.entries()).map(([date, { workout, cardio }]) => ({
    date,
    hasWorkoutSlot: !!workout,
    hasCardioSlot: !!cardio,
    workoutSatisfiedByRest: workout ? isSlotSatisfiedByRest(workout, dayTypeMap) : false,
    cardioSatisfiedByRest: cardio ? isSlotSatisfiedByRest(cardio, dayTypeMap) : false,
  }));
}

async function ensurePlannedSlotSnapshots(range: TimeRange, timeZone: string): Promise<{
  snapshots: PlannedSlotSnapshot[];
  dayTypeMap: Map<string, DayType>;
  visibleStart: Date;
  weekStarts: Date[];
}> {
  const user = await getAuthUser();
  const todayKey = zonedDateKey(new Date(), timeZone);
  const visibleStart = getVisibleStart(range, user?.created_at, timeZone);
  const start = dateKeyToLocalDate(startOfWeekDateKey(localDateStr(visibleStart)));
  const end = dateKeyToLocalDate(startOfWeekDateKey(todayKey));
  end.setDate(end.getDate() + 6);
  const weekStarts = weekStartsBetween(start, end);
  const visibleStartStr = localDateStr(visibleStart);

  const { snapshots, dayTypeMap } = await getPlannedSlotSnapshotsInRange(start, end, timeZone);

  return {
    snapshots: snapshots.filter((snapshot) => snapshot.date >= visibleStartStr),
    dayTypeMap,
    visibleStart,
    weekStarts,
  };
}

/** The Sundays from the week of `visibleStart` through the current week. */
export function adherenceWeekStarts(visibleStart: Date, timeZone: string): Date[] {
  return weekStartsBetween(visibleStart, dateKeyToLocalDate(zonedDateKey(new Date(), timeZone)));
}

export function deriveAdherenceWeeks({ weekStarts, snapshots, activities, ...shared }: {
  weekStarts: Date[];
  visibleStart: string;
  snapshots: PlannedSlotSnapshot[];
  dayTypeMap: Map<string, DayType>;
  activities: Activity[];
  now: Date;
  timeZone: string;
}): AdherenceWeek[] {
  // Sort rows into weeks once, rather than searching the whole history again for every week.
  const activitiesByWeek = Map.groupBy(activities, (activity) => startOfWeekDateKey(zonedDateKey(activity.start_time, shared.timeZone)));
  const snapshotsByWeek = Map.groupBy(snapshots, (snapshot) => snapshot.week_start);
  return weekStarts.map(localDateStr).map((weekStart) =>
    deriveAdherenceWeek({
      ...shared,
      weekStart,
      snapshots: snapshotsByWeek.get(weekStart) ?? [],
      activities: activitiesByWeek.get(weekStart) ?? [],
    })
  );
}

/** Adherence for one week, counting only slots and activities on or after `visibleStart`. */
export function deriveAdherenceWeek({ weekStart, visibleStart, snapshots, dayTypeMap, activities, now, timeZone }: {
  weekStart: string;
  visibleStart: string;
  snapshots: PlannedSlotSnapshot[];
  dayTypeMap: Map<string, DayType>;
  activities: Activity[];
  now: Date;
  timeZone: string;
}): AdherenceWeek {
  const weekEnd = addDateKeyDays(weekStart, 6);
  const slots = snapshots
    .filter((snapshot) => snapshot.week_start === weekStart && snapshot.date >= visibleStart)
    .sort((a, b) => a.day_of_week - b.day_of_week || a.slot.localeCompare(b.slot))
    .flatMap((snapshot) => {
      const slot = snapshotToPlannedSlot(snapshot, dayTypeMap);
      return slot ? [slot] : [];
    });
  const weekActivities = activities.filter((activity) => {
    const date = zonedDateKey(activity.start_time, timeZone);
    return date >= visibleStart && date >= weekStart && date <= weekEnd;
  });
  return { ...deriveAdherence(slots, weekActivities, now, timeZone), weekStart };
}

export async function getAdherenceHistory(range: TimeRange): Promise<AdherenceWeek[]> {
  const [supabase, timeZone] = await Promise.all([createClient(), getUserTimeZone()]);
  const now = new Date();
  const todayKey = zonedDateKey(now, timeZone);
  const end = dateKeyToLocalDate(startOfWeekDateKey(todayKey));
  end.setDate(end.getDate() + 6);
  const { snapshots, dayTypeMap, visibleStart, weekStarts } = await ensurePlannedSlotSnapshots(range, timeZone);
  const visibleStartStr = localDateStr(visibleStart);
  const endExclusiveKey = addDateKeyDays(localDateStr(end), 1);

  if (weekStarts.length === 0) return [];

  const activitiesRes = await fetchAllRows(() => supabase
    .from("activities")
    .select("id, user_id, strava_activity_id, type, day_type_id, start_time, duration, source, distance, avg_heartrate, max_heartrate, suffer_score, calories, elevation_gain, avg_pace, tags, notes, name, summary_polyline, splits, best_efforts, avg_cadence, avg_watts, elapsed_time, max_speed, average_temp")
    .gte("start_time", zonedDateTimeToUtc(visibleStartStr, timeZone).toISOString())
    .lt("start_time", zonedDateTimeToUtc(endExclusiveKey, timeZone).toISOString())
    .order("id"));

  if (activitiesRes.error) console.error("[query] adherence activities failed", activitiesRes.error.message);

  const activities = (activitiesRes.data ?? []) as unknown as Activity[];

  return deriveAdherenceWeeks({ weekStarts, visibleStart: visibleStartStr, snapshots, dayTypeMap, activities, now, timeZone });
}

export async function getCurrentWeekAdherence(): Promise<AdherenceWeek> {
  const [history, timeZone] = await Promise.all([getAdherenceHistory("week"), getUserTimeZone()]);
  return history[history.length - 1] ?? {
    weekStart: startOfWeekDateKey(zonedDateKey(new Date(), timeZone)),
    slots: [],
    summary: { planned: 0, completed: 0, swapped: 0, missed: 0, skipped: 0, pending: 0, completionRate: null },
  };
}
