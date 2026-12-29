import { rpeFor, type ExerciseFeel } from "@/lib/exercise-feel";

/** One workout's best effort on a lift, scored with `effortScore`. */
export interface LiftSession {
  startTime: string;
  score: number;
}

export interface LiftStall {
  /** Sessions and days since the lift last improved. */
  sessions: number;
  days: number;
  /** The latest sessions are clearly below the best, not just level with it. */
  slipping: boolean;
}

/** How far back to look. Older bests say little about whether current training is working. */
export const PROGRESS_WINDOW_DAYS = 120;

const DAY_MS = 86_400_000;
const MIN_STALLED_SESSIONS = 4;
const MIN_STALLED_DAYS = 21;
const STILL_TRAINED_DAYS = 21;
/** This long without a lift is a break. What came before it no longer describes current strength. */
export const BREAK_DAYS = 28;
/** Smaller changes than this are rounding and day-to-day noise. They still add up to progress. */
const IMPROVEMENT = 1.005;
const SLIPPING = 0.95;

/**
 * Estimated 1RM that also credits reps left in reserve (10 - RPE), so the same set done more easily
 * counts as progress. RPE typed in per set is ignored: most of it was habit, and next to the default
 * for unrated sets it would look like a lift getting harder. Must match `effort_score` in
 * 057_ignore_old_rpe_in_effort_score.sql.
 */
export function effortScore(weight: number, reps: number, feel: ExerciseFeel | null): number {
  return weight * (1 + (reps + 10 - rpeFor(feel)) / 30);
}

/** Returns null while a lift is improving, or when there is too little to judge it by. */
export function detectStall(sessions: LiftSession[], now: Date): LiftStall | null {
  const all = sessions
    .map(({ startTime, score }) => ({ time: Date.parse(startTime), score }))
    .filter(({ time, score }) => score > 0 && now.getTime() - time <= PROGRESS_WINDOW_DAYS * DAY_MS)
    .sort((a, b) => a.time - b.time);

  // Lifts drop during a long break, so only judge what came after the latest one.
  const afterBreak = all.findLastIndex((session, i) => i > 0 && session.time - all[i - 1].time > BREAK_DAYS * DAY_MS);
  const recent = all.slice(Math.max(0, afterBreak));
  const last = recent[recent.length - 1];
  if (!last || now.getTime() - last.time > STILL_TRAINED_DAYS * DAY_MS) return null;

  let best = 0;
  let bestIndex = 0;
  recent.forEach(({ score }, i) => {
    if (score > best * IMPROVEMENT) {
      best = score;
      bestIndex = i;
    }
  });

  const stalledSessions = recent.length - 1 - bestIndex;
  const days = Math.round((last.time - recent[bestIndex].time) / DAY_MS);
  if (stalledSessions < MIN_STALLED_SESSIONS || days < MIN_STALLED_DAYS) return null;

  const latestBest = Math.max(...recent.slice(-2).map(({ score }) => score));
  return { sessions: stalledSessions, days, slipping: latestBest < best * SLIPPING };
}
