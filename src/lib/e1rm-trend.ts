import { workingSets, type ExerciseSession } from "@/lib/exercise-history";
import { BREAK_DAYS } from "@/lib/lift-progress";

export interface E1RMTrendPoint {
  time: number;
  /** Best estimated 1RM at the working weight, so a high-rep drop set is not a spike. */
  e1rm: number;
  /** Null for the first sessions, and again after a break. */
  trend: number | null;
}

const WINDOW = 5;
const BEST = 3;

/**
 * Oldest first. The trend averages the best 3 of the last 5 sessions, so one or two bad days do not
 * move it. It starts over after a break, because strength from before says little about after.
 */
export function e1rmTrend(sessions: ExerciseSession[]): E1RMTrendPoint[] {
  const points = sessions
    .map((session) => ({ time: Date.parse(session.startTime), e1rm: Math.max(...workingSets(session).map((set) => set.e1rm)) }))
    .sort((a, b) => a.time - b.time);

  let blockStart = 0;
  return points.map((point, i) => {
    if (i > 0 && point.time - points[i - 1].time >= BREAK_DAYS * 86_400_000) blockStart = i;
    const recent = points.slice(Math.max(blockStart, i - WINDOW + 1), i + 1).map(({ e1rm }) => e1rm);
    const best = recent.sort((a, b) => b - a).slice(0, BEST);
    return { ...point, trend: best.length < BEST ? null : best.reduce((sum, value) => sum + value, 0) / BEST };
  });
}
