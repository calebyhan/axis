import { withOfflineDb } from "@/lib/offline/database";
import type { SaveWorkoutPayload } from "@/lib/workout-payload";

/** A finished workout that has not reached the server yet. */
export interface PendingWorkout {
  key: string;
  userId: string;
  /** Workout type, for display only. */
  label: string;
  /** Why the server refused it. Such a workout waits for the user instead of retrying by itself. */
  error: string | null;
  payload: SaveWorkoutPayload;
}

export function createPendingWorkout(userId: string, label: string, payload: SaveWorkoutPayload): PendingWorkout {
  return { key: `${userId}:${payload.start_time}`, userId, label, error: null, payload };
}

export async function listPendingWorkouts(userId: string): Promise<PendingWorkout[]> {
  const all = await withOfflineDb((db) => db.getAll("pending_workouts"));
  return all
    .filter((workout) => workout.userId === userId)
    .sort((a, b) => a.payload.start_time.localeCompare(b.payload.start_time));
}

export async function putPendingWorkout(workout: PendingWorkout): Promise<void> {
  await withOfflineDb((db) => db.put("pending_workouts", workout));
}

export async function removePendingWorkout(key: string): Promise<void> {
  await withOfflineDb((db) => db.delete("pending_workouts", key));
}
