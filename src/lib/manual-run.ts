export interface ManualRun {
  start_time: string;
  duration: number; // seconds
  distance: number; // meters
  suffer_score: number;
  notes: string | null;
}

/** Phones can be a little ahead of the server. */
const CLOCK_DIFFERENCE_MS = 5 * 60_000;

/** Returns what is wrong with a run, or null when it can be saved. */
export function manualRunError(run: ManualRun, now = new Date()): string | null {
  const start = Date.parse(run.start_time);
  if (Number.isNaN(start)) return "Enter a valid date and time.";
  if (start > now.getTime() + CLOCK_DIFFERENCE_MS) return "A run can't start in the future.";
  if (!Number.isFinite(run.duration) || run.duration < 1) return "Enter a valid duration.";
  if (!Number.isFinite(run.distance) || run.distance <= 0) return "Enter a valid distance.";
  if (!Number.isFinite(run.suffer_score) || run.suffer_score < 0 || run.suffer_score > 200) return "Choose an effort from 1 to 5.";
  return null;
}

/** The columns a person fills in, without anything else a client sent along. */
export function manualRunRow({ start_time, duration, distance, suffer_score, notes }: ManualRun) {
  return { start_time: new Date(start_time).toISOString(), duration: Math.floor(duration), distance, suffer_score, notes: notes?.trim() || null };
}
