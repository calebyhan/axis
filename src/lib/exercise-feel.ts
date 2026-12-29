export const EXERCISE_FEELS = ["easy", "good", "hard"] as const;

/** How an exercise felt, answered once after its sets. Saved on each of them. */
export type ExerciseFeel = (typeof EXERCISE_FEELS)[number];

export const FEEL_LABELS: Record<ExerciseFeel, string> = { easy: "Easy", good: "Good", hard: "Hard" };

/** Training load and stall detection still work in RPE. */
const FEEL_RPE: Record<ExerciseFeel, number> = { easy: 6, good: 7, hard: 9 };

/** A skipped answer counts as Good. */
const DEFAULT_RPE = FEEL_RPE.good;

export function isExerciseFeel(value: unknown): value is ExerciseFeel {
  return EXERCISE_FEELS.includes(value as ExerciseFeel);
}

/** `loggedRpe` is the one typed in for the set, back when sets had their own. */
export function rpeFor(feel: ExerciseFeel | null | undefined, loggedRpe?: number | null): number {
  return feel ? FEEL_RPE[feel] : loggedRpe ?? DEFAULT_RPE;
}

/** Null when nobody rated the set. The default RPE says nothing, because most sets kept it. */
export function describeFeel(feel: ExerciseFeel | null | undefined, rpe: number | null | undefined): string | null {
  if (feel) return FEEL_LABELS[feel];
  return rpe == null || rpe === DEFAULT_RPE ? null : `RPE ${rpe}`;
}
