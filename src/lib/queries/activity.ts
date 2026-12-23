import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { classifyEffort, type EffortTier } from "@/lib/effort-classification";
import { estimateVDOT, estimateVO2maxFromHR } from "@/lib/vdot";
import { DEFAULT_MAX_HEART_RATE, resolveActiveHRZones } from "@/lib/hr-zones";
import { normalizePaceZones } from "@/lib/pace-zones";
import { computeStrengthBalance, strengthInputsFromExerciseSets, type StrengthBalanceSummary, type StrengthSetDescriptor } from "@/lib/strength-balance";
import { computeE1RM } from "@/lib/e1rm";
import type { MuscleGroup } from "@/types";

export async function getActivitiesFeed(type?: "run" | "workout", limit = 30) {
  const supabase = await createClient();

  let query = supabase
    .from("activities")
    .select("id, user_id, strava_activity_id, type, day_type_id, start_time, duration, source, distance, avg_heartrate, suffer_score, avg_pace, name, summary_polyline, elevation_gain, avg_cadence, elapsed_time, best_efforts")
    .order("start_time", { ascending: false })
    .limit(limit);

  if (type === "run") {
    query = query.in("type", ["run", "manual_run"]);
  } else if (type === "workout") {
    query = query.eq("type", "workout");
  }

  const { data, error } = await query;
  if (error) console.error("[query] getActivitiesFeed failed", error.message);
  return data ?? [];
}

// `db` lets callers without a cookie-based session (webhook ingestion, background triggers)
// inject an admin client instead of relying on the request-scoped session client.
export async function getActivityWithSets(activityId: string, db?: SupabaseClient) {
  const supabase = db ?? await createClient();

  const [{ data: activity, error: activityError }, { data: sets, error: setsError }] = await Promise.all([
    supabase.from("activities").select("*").eq("id", activityId).single(),
    supabase
      .from("session_sets")
      .select("*, exercise:exercises(*)")
      .eq("activity_id", activityId)
      .order("set_number"),
  ]);

  if (activityError) console.error("[query] getActivityWithSets activity failed", activityError.message);
  if (setsError) console.error("[query] getActivityWithSets sets failed", setsError.message);

  return { activity, sets: sets ?? [] };
}

export async function getPreviousWorkoutByType(
  opts: { dayTypeId: string } | { name: string },
  beforeTime: string,
  currentId: string
) {
  const supabase = await createClient();

  let q = supabase
    .from("activities")
    .select("id, start_time, name, day_type_id")
    .eq("type", "workout")
    .neq("id", currentId)
    .lt("start_time", beforeTime)
    .order("start_time", { ascending: false })
    .limit(1);

  if ("dayTypeId" in opts) {
    q = q.eq("day_type_id", opts.dayTypeId);
  } else {
    q = q.eq("name", opts.name);
  }

  const { data: prev, error: prevError } = await q.single();

  if (prevError) return null;

  const { data: sets, error: setsError } = await supabase
    .from("session_sets")
    .select("exercise_id, reps, weight, exercise:exercises(name)")
    .eq("activity_id", prev.id);

  if (setsError) console.error("[query] getPreviousWorkoutByName sets failed", setsError.message);

  return { activity: prev, sets: sets ?? [] };
}

export interface RunTrailingWindowEntry {
  activityId: string;
  startTime: string;
  distance: number;
  duration: number;
  avgHeartrate: number | null;
  avgPace: number | null;
  vdot: number | null;
  vo2max: number | null;
}

export interface RunTrailingWindow {
  tier: EffortTier;
  entries: RunTrailingWindowEntry[];
  // Current run's VDOT minus the median VDOT of same-tier peer runs, or null if there aren't enough peers.
  vdotDeltaVsPeers: number | null;
  // Current run's avg HR minus the average HR of peer runs at a matched pace (within 5%), in bpm.
  hrDriftVsPeers: number | null;
}

interface RunForTrailingWindow {
  id: string;
  start_time: string;
  distance: number | null;
  duration: number | null;
  avg_heartrate: number | null;
  avg_pace: number | null;
}

// Compares this run against recent runs of the same effort tier, computing the deltas
// (VDOT vs. peers, HR drift at matched pace) the AI summary narrates. All comparison math
// happens here so the prompt only ever receives pre-computed numbers, never a raw list to
// compare itself against.
// `db`/`userId` let callers without a cookie-based session (webhook ingestion, background
// triggers) inject an admin client + explicit user id instead of relying on auth.getUser().
export async function getRunTrailingWindow(
  activity: RunForTrailingWindow,
  tier: EffortTier,
  limit = 8,
  opts?: { db?: SupabaseClient; userId?: string }
): Promise<RunTrailingWindow> {
  const supabase = opts?.db ?? await createClient();
  const userId = opts?.userId ?? (await supabase.auth.getUser()).data.user?.id;

  const [{ data: priorRuns, error }, profileRes] = await Promise.all([
    supabase
      .from("activities")
      .select("id, start_time, distance, duration, avg_heartrate, avg_pace, suffer_score, best_efforts, splits, laps")
      .in("type", ["run", "manual_run"])
      .neq("id", activity.id)
      .lt("start_time", activity.start_time)
      .order("start_time", { ascending: false })
      .limit(40),
    userId
      ? supabase
          .from("profiles")
          .select("hr_zones, hr_zone_method, max_heart_rate, strava_hr_zones, pace_zones")
          .eq("id", userId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (error) console.error("[query] getRunTrailingWindow failed", error.message);

  const hrZones = resolveActiveHRZones(profileRes.data);
  const paceZones = normalizePaceZones(profileRes.data?.pace_zones);
  const maxHeartRate = profileRes.data?.max_heart_rate ?? DEFAULT_MAX_HEART_RATE;

  const sameTierRuns = (priorRuns ?? [])
    .filter((run) => classifyEffort(run, hrZones, paceZones).tier === tier)
    .slice(0, limit);

  const entries: RunTrailingWindowEntry[] = sameTierRuns.map((run) => {
    const distance = run.distance ?? 0;
    const duration = run.duration ?? 0;
    return {
      activityId: run.id,
      startTime: run.start_time,
      distance,
      duration,
      avgHeartrate: run.avg_heartrate,
      avgPace: run.avg_pace,
      vdot: estimateVDOT(distance, duration),
      vo2max: run.avg_heartrate != null ? estimateVO2maxFromHR(run.avg_heartrate, maxHeartRate, distance, duration) : null,
    };
  });

  const currentVdot = estimateVDOT(activity.distance ?? 0, activity.duration ?? 0);
  const peerVdots = entries.map((e) => e.vdot).filter((v): v is number => v != null).sort((a, b) => a - b);
  const medianPeerVdot = peerVdots.length > 0 ? peerVdots[Math.floor(peerVdots.length / 2)] : null;
  const vdotDeltaVsPeers = currentVdot != null && medianPeerVdot != null
    ? Math.round((currentVdot - medianPeerVdot) * 10) / 10
    : null;

  const currentPace = activity.avg_pace;
  const matchedPacePeers = currentPace
    ? entries.filter((e) => e.avgPace != null && Math.abs(e.avgPace - currentPace) / currentPace <= 0.05 && e.avgHeartrate != null)
    : [];
  const avgPeerHR = matchedPacePeers.length > 0
    ? matchedPacePeers.reduce((sum, e) => sum + (e.avgHeartrate ?? 0), 0) / matchedPacePeers.length
    : null;
  const hrDriftVsPeers = activity.avg_heartrate != null && avgPeerHR != null
    ? Math.round(activity.avg_heartrate - avgPeerHR)
    : null;

  return { tier, entries, vdotDeltaVsPeers, hrDriftVsPeers };
}

export interface WorkoutSessionBalanceEntry {
  activityId: string;
  date: string;
  balance: StrengthBalanceSummary;
}

export interface WorkoutNearMiss {
  exerciseName: string;
  currentE1RM: number;
  priorBestE1RM: number;
  priorBestDate: string;
  repsScheme: string;
}

export interface WorkoutTrailingWindow {
  sessions: WorkoutSessionBalanceEntry[]; // ordered oldest to newest, current session last
  streakAxisLabel: string | null; // e.g. "Pull lagging Push"
  streakLength: number; // consecutive sessions (including current) with the same axis flagged
  nearMisses: WorkoutNearMiss[];
}

interface WorkoutSetRow {
  activity_id: string;
  exercise_id: string;
  reps: number;
  weight: number;
  created_at: string;
  activities?: { id: string; start_time: string } | { id: string; start_time: string }[] | null;
  exercises?: {
    name: string;
    movement_pattern: StrengthSetDescriptor["movementPattern"];
    primary_muscles: MuscleGroup[];
    secondary_muscles: MuscleGroup[];
    muscle_tags?: string[];
  } | {
    name: string;
    movement_pattern: StrengthSetDescriptor["movementPattern"];
    primary_muscles: MuscleGroup[];
    secondary_muscles: MuscleGroup[];
    muscle_tags?: string[];
  }[] | null;
}

function firstRelation<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

// Looks at the trailing weeks of strength sessions to detect persistence (the same balance
// axis lagging session after session) and near-miss PRs, so the AI summary can narrate a
// multi-session trend instead of restating this session's own balance nudges.
export async function getWorkoutTrailingWindow(activityId: string, weeks = 6, db?: SupabaseClient): Promise<WorkoutTrailingWindow> {
  const supabase = db ?? await createClient();

  const { data: currentActivity, error: activityError } = await supabase
    .from("activities")
    .select("id, start_time")
    .eq("id", activityId)
    .single();

  if (activityError || !currentActivity) {
    return { sessions: [], streakAxisLabel: null, streakLength: 0, nearMisses: [] };
  }

  const windowStartInstant = new Date(
    new Date(currentActivity.start_time).getTime() - weeks * 7 * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data: rows, error } = await supabase
    .from("session_sets")
    .select(
      "activity_id, exercise_id, reps, weight, created_at, activities!inner(id, start_time, type), exercises!inner(name, movement_pattern, primary_muscles, secondary_muscles, muscle_tags)"
    )
    .eq("activities.type", "workout")
    .lte("activities.start_time", currentActivity.start_time)
    .gte("activities.start_time", windowStartInstant)
    .order("activities.start_time", { ascending: true });

  if (error) console.error("[query] getWorkoutTrailingWindow failed", error.message);

  const byActivity = new Map<string, { startTime: string; rows: WorkoutSetRow[] }>();
  for (const row of (rows ?? []) as WorkoutSetRow[]) {
    const act = firstRelation(row.activities);
    if (!act) continue;
    const entry = byActivity.get(act.id) ?? { startTime: act.start_time, rows: [] };
    entry.rows.push(row);
    byActivity.set(act.id, entry);
  }

  const orderedActivityIds = Array.from(byActivity.entries())
    .sort(([, a], [, b]) => a.startTime.localeCompare(b.startTime))
    .map(([id]) => id);

  const sessions: WorkoutSessionBalanceEntry[] = orderedActivityIds.map((id) => {
    const entry = byActivity.get(id)!;
    const descriptors: StrengthSetDescriptor[] = entry.rows.map((row) => {
      const ex = firstRelation(row.exercises);
      return {
        exerciseId: row.exercise_id,
        name: ex?.name,
        movementPattern: ex?.movement_pattern ?? "other",
        primaryMuscles: ex?.primary_muscles ?? [],
        secondaryMuscles: ex?.secondary_muscles ?? [],
        muscleTags: ex?.muscle_tags ?? [],
      };
    });
    return {
      activityId: id,
      date: entry.startTime,
      balance: computeStrengthBalance(strengthInputsFromExerciseSets(descriptors), { scopeLabel: "that session", nudgeLimit: 1 }),
    };
  });

  // ── Persistence: does the current session's worst-flagged axis match prior sessions? ──
  const currentSession = sessions[sessions.length - 1] ?? null;
  const flaggedAxes = currentSession?.balance.axes.filter((axis) => axis.score !== null && axis.status !== "balanced") ?? [];
  const worstAxis = flaggedAxes.toSorted((a, b) => (a.score ?? 100) - (b.score ?? 100))[0] ?? null;

  let streakAxisLabel: string | null = null;
  let streakLength = 0;

  if (worstAxis && worstAxis.lowSide) {
    const lowLabel = worstAxis.lowSide === "left" ? worstAxis.leftLabel : worstAxis.rightLabel;
    const dominantLabel = worstAxis.lowSide === "left" ? worstAxis.rightLabel : worstAxis.leftLabel;
    streakAxisLabel = `${lowLabel} lagging ${dominantLabel}`;

    for (let i = sessions.length - 1; i >= 0; i--) {
      const axis = sessions[i].balance.axes.find((a) => a.id === worstAxis.id);
      if (axis && axis.lowSide === worstAxis.lowSide && axis.status !== "balanced") {
        streakLength += 1;
      } else {
        break;
      }
    }
  }

  // ── Near misses: current session's best e1RM per exercise vs. the best e1RM before it ──
  const priorBestByExercise = new Map<string, { e1rm: number; date: string; repsScheme: string }>();
  const currentBestByExercise = new Map<string, { e1rm: number; name: string; repsScheme: string }>();

  for (const activityIdInWindow of orderedActivityIds) {
    const entry = byActivity.get(activityIdInWindow)!;
    const isCurrent = activityIdInWindow === activityId;
    for (const row of entry.rows) {
      const e1rm = computeE1RM(row.weight, row.reps);
      const repsScheme = `${row.reps}x${row.weight}`;
      if (isCurrent) {
        const existing = currentBestByExercise.get(row.exercise_id);
        if (!existing || e1rm > existing.e1rm) {
          const ex = firstRelation(row.exercises);
          currentBestByExercise.set(row.exercise_id, { e1rm, name: ex?.name ?? "Exercise", repsScheme });
        }
      } else {
        const existing = priorBestByExercise.get(row.exercise_id);
        if (!existing || e1rm > existing.e1rm) {
          priorBestByExercise.set(row.exercise_id, { e1rm, date: entry.startTime, repsScheme });
        }
      }
    }
  }

  const nearMisses: WorkoutNearMiss[] = [];
  for (const [exerciseId, current] of currentBestByExercise.entries()) {
    const prior = priorBestByExercise.get(exerciseId);
    if (!prior || current.e1rm > prior.e1rm) continue;
    const gapRatio = (prior.e1rm - current.e1rm) / prior.e1rm;
    if (gapRatio <= 0.05) {
      nearMisses.push({
        exerciseName: current.name,
        currentE1RM: Math.round(current.e1rm * 10) / 10,
        priorBestE1RM: Math.round(prior.e1rm * 10) / 10,
        priorBestDate: prior.date,
        repsScheme: prior.repsScheme,
      });
    }
  }

  return { sessions, streakAxisLabel, streakLength, nearMisses };
}

async function getWorkoutMuscleCoverage(activityId: string): Promise<Partial<Record<MuscleGroup, number>>> {
  const supabase = await createClient();
  const { data: sets, error } = await supabase
    .from("session_sets")
    .select("exercise:exercises(primary_muscles, secondary_muscles)")
    .eq("activity_id", activityId);

  if (error) console.error("[query] getWorkoutMuscleCoverage failed", error.message);

  const coverage: Partial<Record<MuscleGroup, number>> = {};
  for (const s of sets ?? []) {
    const exRaw = s.exercise as unknown;
    const ex = (Array.isArray(exRaw) ? exRaw[0] : exRaw) as { primary_muscles: MuscleGroup[]; secondary_muscles: MuscleGroup[] } | null;
    if (!ex) continue;
    for (const m of ex.primary_muscles ?? []) {
      coverage[m] = (coverage[m] ?? 0) + 1;
    }
  }
  return coverage;
}

export async function getWorkoutsBulkData(activityIds: string[]): Promise<
  Record<string, { coverage: Partial<Record<MuscleGroup, number>>; exerciseCount: number; totalVolume: number }>
> {
  if (activityIds.length === 0) return {};
  const supabase = await createClient();
  const { data: sets, error } = await fetchAllRows(() =>
    supabase
      .from("session_sets")
      .select("activity_id, exercise_id, weight, reps, exercise:exercises(primary_muscles, secondary_muscles)")
      .in("activity_id", activityIds)
      .order("id")
  );

  if (error) console.error("[query] getWorkoutsBulkData failed", error.message);

  const result: Record<string, { coverage: Partial<Record<MuscleGroup, number>>; exerciseCount: number; totalVolume: number }> = {};

  for (const s of sets ?? []) {
    if (!result[s.activity_id]) {
      result[s.activity_id] = { coverage: {}, exerciseCount: 0, totalVolume: 0 };
    }
    const entry = result[s.activity_id];
    entry.totalVolume += (s.weight ?? 0) * (s.reps ?? 0);

    const exRaw = s.exercise as unknown;
    const ex = (Array.isArray(exRaw) ? exRaw[0] : exRaw) as { primary_muscles: MuscleGroup[]; secondary_muscles: MuscleGroup[] } | null;
    if (!ex) continue;
    for (const m of ex.primary_muscles ?? []) {
      entry.coverage[m] = (entry.coverage[m] ?? 0) + 1;
    }
  }

  // compute exerciseCount per activity
  const exerciseIdsByActivity: Record<string, Set<string>> = {};
  for (const s of sets ?? []) {
    if (!exerciseIdsByActivity[s.activity_id]) exerciseIdsByActivity[s.activity_id] = new Set();
    exerciseIdsByActivity[s.activity_id].add(s.exercise_id);
  }
  for (const [id, exIds] of Object.entries(exerciseIdsByActivity)) {
    result[id].exerciseCount = exIds.size;
  }

  return result;
}

async function getWorkoutCoverageAndStats(activityId: string): Promise<{
  coverage: Partial<Record<MuscleGroup, number>>;
  exerciseCount: number;
  totalVolume: number;
}> {
  const supabase = await createClient();
  const { data: sets, error } = await supabase
    .from("session_sets")
    .select("exercise_id, weight, reps, exercise:exercises(primary_muscles, secondary_muscles)")
    .eq("activity_id", activityId);

  if (error) console.error("[query] getWorkoutCoverageAndStats failed", error.message);

  const coverage: Partial<Record<MuscleGroup, number>> = {};
  const exerciseIds = new Set<string>();
  let totalVolume = 0;

  for (const s of sets ?? []) {
    exerciseIds.add(s.exercise_id);
    totalVolume += (s.weight ?? 0) * (s.reps ?? 0);

    const exRaw = s.exercise as unknown;
    const ex = (Array.isArray(exRaw) ? exRaw[0] : exRaw) as { primary_muscles: MuscleGroup[]; secondary_muscles: MuscleGroup[] } | null;
    if (!ex) continue;
    for (const m of ex.primary_muscles ?? []) {
      coverage[m] = (coverage[m] ?? 0) + 1;
    }
  }

  return { coverage, exerciseCount: exerciseIds.size, totalVolume };
}
