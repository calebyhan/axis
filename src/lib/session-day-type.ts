import { muscleFocusMatchScore, MUSCLE_FOCUS_MATCH_THRESHOLD } from "@/lib/last-session";
import type { DayType, MuscleGroup, SessionState } from "@/types";

type SessionDayTypes = Pick<SessionState, "dayType" | "dayTypeOverride">;

/** The type this session is being trained as: the user's pick, else the schedule's. */
export function effectiveSessionDayType(session: SessionDayTypes): DayType | null {
  return session.dayTypeOverride ?? session.dayType;
}

/**
 * The type to store on the saved workout. An explicit pick always wins;
 * otherwise infer from the muscles worked, since the schedule is only a guess
 * at what was actually trained.
 */
export function resolveSavedDayType(
  session: SessionDayTypes,
  workedMuscles: MuscleGroup[],
  allDayTypes: DayType[]
): DayType | null {
  if (session.dayTypeOverride) return session.dayTypeOverride;

  const worked = new Set(workedMuscles);
  let best: DayType | null = null;
  let bestScore = 0;
  for (const dayType of allDayTypes) {
    const score = muscleFocusMatchScore(dayType.muscle_focus, worked);
    if (score > bestScore) {
      bestScore = score;
      best = dayType;
    }
  }
  return bestScore >= MUSCLE_FOCUS_MATCH_THRESHOLD ? best : session.dayType;
}
