import { computeE1RM } from "@/lib/e1rm";
import { isExerciseFeel, type ExerciseFeel } from "@/lib/exercise-feel";

export interface ExerciseSet {
  setNumber: number;
  reps: number;
  weight: number;
  rpe: number | null;
  e1rm: number;
}

/** One exercise within one workout. */
export interface ExerciseSession {
  activityId: string;
  startTime: string;
  feel: ExerciseFeel | null;
  /** In the order they were done. Never empty. */
  sets: ExerciseSet[];
}

export interface ExerciseSessionQueryRow {
  id: string;
  start_time: string;
  session_sets: { set_number: number; reps: number; weight: number; rpe: number | null; feel: string | null }[];
}

/**
 * For reading `activities` filtered by `session_sets.exercise_id`. Going through the workout keeps
 * sessions whole under a limit, and orders them by when they happened instead of when they were saved.
 */
export const EXERCISE_SESSION_SELECT = "id, start_time, session_sets!inner(set_number, reps, weight, rpe, feel)";

/** Newest first. Sets saved together share a `created_at`, so only `set_number` gives their order. */
export function toExerciseSessions(rows: ExerciseSessionQueryRow[]): ExerciseSession[] {
  return rows
    .filter((row) => row.session_sets.length > 0)
    .map((row) => ({
      activityId: row.id,
      startTime: row.start_time,
      feel: row.session_sets.map(({ feel }) => feel).find(isExerciseFeel) ?? null,
      sets: row.session_sets
        .toSorted((a, b) => a.set_number - b.set_number)
        .map(({ set_number, reps, weight, rpe }) => ({ setNumber: set_number, reps, weight, rpe, e1rm: computeE1RM(weight, reps) })),
    }))
    .sort((a, b) => Date.parse(b.startTime) - Date.parse(a.startTime));
}

/** The sets at the session's heaviest weight. Lighter ones are warm-ups, drop sets or tiredness. */
export function workingSets(session: ExerciseSession): ExerciseSet[] {
  const heaviest = Math.max(...session.sets.map((set) => set.weight));
  // Converting pounds to kilograms and back can leave tiny differences.
  return session.sets.filter((set) => heaviest - set.weight < 0.05);
}

/** The highest estimated 1RM of all sets, drop sets included, the same way Stats counts records. */
export function bestSet(sets: ExerciseSet[]): ExerciseSet | null {
  return sets.reduce<ExerciseSet | null>((best, set) => (!best || set.e1rm > best.e1rm ? set : best), null);
}
