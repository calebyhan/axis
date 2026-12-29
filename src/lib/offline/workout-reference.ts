import { withOfflineDb } from "@/lib/offline/database";
import type { DayType, Exercise, Units } from "@/types";

/** What the workout screen needs to be usable without a connection. */
interface WorkoutReference {
  exercises: Exercise[];
  allDayTypes: DayType[];
  /** Most recent first. Absent in copies stored by older versions. */
  recentExerciseIds?: string[];
}

async function read<T>(key: string): Promise<T | null> {
  try {
    return ((await withOfflineDb((db) => db.get("reference", key))) as T | undefined) ?? null;
  } catch (err) {
    console.error("[offline] reference read failed", String(err));
    return null;
  }
}

async function write(key: string, value: unknown): Promise<void> {
  try {
    await withOfflineDb((db) => db.put("reference", value, key));
  } catch (err) {
    console.error("[offline] reference write failed", String(err));
  }
}

export const readWorkoutReference = () => read<WorkoutReference>("workout");
export const storeWorkoutReference = (reference: WorkoutReference) => write("workout", reference);
export const readStoredUnits = () => read<Units>("units");
export const storeUnits = (units: Units) => write("units", units);
