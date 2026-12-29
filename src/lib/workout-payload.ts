import { isExerciseFeel, type ExerciseFeel } from "@/lib/exercise-feel";

export interface WorkoutSetPayload {
  exercise_id: string;
  set_number: number;
  reps: number;
  weight: number;
  rpe: number;
  /** Absent in workouts queued before the question existed. */
  feel?: ExerciseFeel | null;
}

export interface SaveWorkoutPayload {
  start_time: string;
  duration: number;
  day_type_id: string | null;
  sets: WorkoutSetPayload[];
  timezone?: string;
}

/** Returns what is wrong with a workout's sets, or null when they can be saved. */
export function workoutSetsError(sets: (Partial<WorkoutSetPayload> | null)[]): string | null {
  for (const set of sets) {
    if (!set?.exercise_id) return "Invalid exercise in workout.";
    if (!Number.isInteger(set.set_number) || set.set_number! <= 0) return "Invalid set number.";
    if (!Number.isInteger(set.reps) || set.reps! <= 0) return "Reps must be greater than zero.";
    if (!Number.isFinite(set.weight) || set.weight! < 0) return "Weight cannot be negative.";
    if (!Number.isFinite(set.rpe) || set.rpe! < 1 || set.rpe! > 10) return "RPE must be between 1 and 10.";
    if (set.feel != null && !isExerciseFeel(set.feel)) return "Choose Easy, Good or Hard.";
  }
  return null;
}

/** Returns what is wrong with a workout, or null when it can be saved. */
export function workoutPayloadError(payload: Partial<SaveWorkoutPayload> | null): string | null {
  if (!payload || typeof payload !== "object") return "Invalid workout.";
  if (typeof payload.start_time !== "string" || Number.isNaN(Date.parse(payload.start_time))) {
    return "Invalid session start time.";
  }
  if (typeof payload.duration !== "number" || !Number.isFinite(payload.duration) || payload.duration < 0) {
    return "Invalid session duration.";
  }
  if (!Array.isArray(payload.sets) || payload.sets.length === 0) return "Log at least one set before saving.";
  return workoutSetsError(payload.sets);
}

/** The sets as the database functions take them, without anything else a client sent along. */
export function workoutSetRows(sets: WorkoutSetPayload[]) {
  return sets.map(({ exercise_id, set_number, reps, weight, rpe, feel }) => ({
    exercise_id, set_number, reps, weight, rpe, feel: feel ?? null,
  }));
}
