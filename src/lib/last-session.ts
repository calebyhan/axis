import { computeE1RM } from "@/lib/e1rm";
import type { ExerciseFeel } from "@/lib/exercise-feel";
import type { MuscleGroup } from "@/types";

type Relation<T> = T | T[] | null | undefined;

export interface LastSessionSetRow {
  set_number: number;
  reps: number;
  weight: number;
  rpe: number | null;
  feel?: ExerciseFeel | null;
  created_at: string;
  exercise_id: string;
  activities?: Relation<{
    id: string;
    start_time: string;
    day_type_id: string | null;
  }>;
  exercises?: Relation<{
    name: string | null;
    primary_muscles: MuscleGroup[] | null;
  }>;
}

export interface LastSessionSet {
  setNumber: number;
  reps: number;
  weight: number;
  rpe: number | null;
  feel: ExerciseFeel | null;
  e1rm: number;
}

export interface LastSessionExercise {
  exerciseId: string;
  name: string;
  setCount: number;
  topSet: LastSessionSet;
  sets: LastSessionSet[];
}

export type LastSessionMatch = "day_type" | "muscle_focus";

export interface LastSessionSummary {
  activityId: string;
  startTime: string;
  dayTypeId: string | null;
  matchedBy: LastSessionMatch;
  exercises: LastSessionExercise[];
}

export interface SelectLastSessionOptions {
  dayTypeId: string | null;
  muscleFocus: MuscleGroup[] | null;
}

/**
 * Minimum share of a day type's focus muscles a session must hit to count as
 * "the same kind of workout". Matches the threshold the session save path uses
 * when it infers a day type from worked muscles, so recall and labelling agree.
 */
export const MUSCLE_FOCUS_MATCH_THRESHOLD = 0.3;

function firstRelation<T>(value: Relation<T>): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/** Share of `focus` covered by `worked`, in 0..1. Empty focus never matches. */
export function muscleFocusMatchScore(
  focus: MuscleGroup[] | null | undefined,
  worked: Iterable<MuscleGroup>
): number {
  if (!focus || focus.length === 0) return 0;
  const workedSet = worked instanceof Set ? worked : new Set(worked);
  return focus.filter((muscle) => workedSet.has(muscle)).length / focus.length;
}

interface CandidateSession {
  activityId: string;
  startTime: string;
  dayTypeId: string | null;
  workedMuscles: Set<MuscleGroup>;
  rows: LastSessionSetRow[];
}

function compareSetRows(a: LastSessionSetRow, b: LastSessionSetRow): number {
  const created = a.created_at.localeCompare(b.created_at);
  if (created !== 0) return created;
  return a.set_number - b.set_number;
}

function groupIntoSessions(rows: LastSessionSetRow[]): CandidateSession[] {
  const sessions = new Map<string, CandidateSession>();

  for (const row of rows) {
    const activity = firstRelation(row.activities);
    if (!activity) continue;

    let session = sessions.get(activity.id);
    if (!session) {
      session = {
        activityId: activity.id,
        startTime: activity.start_time,
        dayTypeId: activity.day_type_id,
        workedMuscles: new Set<MuscleGroup>(),
        rows: [],
      };
      sessions.set(activity.id, session);
    }

    session.rows.push(row);
    for (const muscle of firstRelation(row.exercises)?.primary_muscles ?? []) {
      session.workedMuscles.add(muscle);
    }
  }

  // Newest first; activity id breaks ties so identical timestamps stay stable.
  return Array.from(sessions.values()).sort((a, b) => {
    const byStart = b.startTime.localeCompare(a.startTime);
    return byStart !== 0 ? byStart : b.activityId.localeCompare(a.activityId);
  });
}

function toSet(row: LastSessionSetRow): LastSessionSet {
  return {
    setNumber: row.set_number,
    reps: row.reps,
    weight: row.weight,
    rpe: row.rpe,
    feel: row.feel ?? null,
    e1rm: computeE1RM(row.weight, row.reps),
  };
}

function summarizeExercises(session: CandidateSession): LastSessionExercise[] {
  const byExercise = new Map<string, LastSessionExercise>();

  for (const row of [...session.rows].sort(compareSetRows)) {
    const set = toSet(row);
    const existing = byExercise.get(row.exercise_id);
    if (existing) {
      existing.sets.push(set);
      existing.setCount += 1;
      if (set.e1rm > existing.topSet.e1rm) existing.topSet = set;
      continue;
    }
    byExercise.set(row.exercise_id, {
      exerciseId: row.exercise_id,
      name: firstRelation(row.exercises)?.name ?? "Unknown exercise",
      setCount: 1,
      topSet: set,
      sets: [set],
    });
  }

  // Insertion order is the order the exercises were logged.
  return Array.from(byExercise.values());
}

/**
 * Picks the most recent saved workout that counts as the same type as the one
 * described by `options`, and summarizes it per exercise.
 *
 * Sessions are matched on `day_type_id` first. That column is nullable and is
 * sometimes inferred at save time, so sessions with no usable day type still
 * match when they hit enough of the target's focus muscles.
 */
export function selectLastSameTypeSession(
  rows: LastSessionSetRow[],
  options: SelectLastSessionOptions
): LastSessionSummary | null {
  const sessions = groupIntoSessions(rows);

  const strictMatch = options.dayTypeId
    ? sessions.find((session) => session.dayTypeId === options.dayTypeId)
    : undefined;
  const match = strictMatch
    ?? sessions.find(
      (session) =>
        muscleFocusMatchScore(options.muscleFocus, session.workedMuscles) >= MUSCLE_FOCUS_MATCH_THRESHOLD
    );

  if (!match) return null;

  const exercises = summarizeExercises(match);
  if (exercises.length === 0) return null;

  return {
    activityId: match.activityId,
    startTime: match.startTime,
    dayTypeId: match.dayTypeId,
    matchedBy: strictMatch ? "day_type" : "muscle_focus",
    exercises,
  };
}
