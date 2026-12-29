import { workingSets, type ExerciseSession } from "@/lib/exercise-history";
import type { ExerciseFeel } from "@/lib/exercise-feel";
import { BREAK_DAYS } from "@/lib/lift-progress";
import { displayWeightToKg, kgToDisplayWeight, roundDisplayWeight, weightUnit } from "@/lib/units";
import type { Units } from "@/types";

export interface NextSet {
  weight: number; // kg
  reps: number;
  /** Why, in words for the person lifting. */
  reason: string;
}

/** A session reduced to what the rules look at. Weights are in the user's unit, where jumps are round numbers. */
interface Session {
  time: number;
  weight: number;
  /** Of the first set at the working weight, before getting tired. */
  reps: number;
  feel: ExerciseFeel | null;
}

const DAY_MS = 86_400_000;
const LONG_BREAK_DAYS = 56;
const USUAL_REPS_SESSIONS = 8;
const DEFAULT_STEP: Record<Units, number> = { imperial: 5, metric: 2.5 };
/** For weights too light to come down by a whole step. */
const FINE_STEP = 2.5;

/** The middle value, or the lower of the two middle ones. */
function usualReps(sessions: Session[]): number {
  const reps = sessions.slice(0, USUAL_REPS_SESSIONS).map((session) => session.reps).sort((a, b) => a - b);
  return reps[Math.floor((reps.length - 1) / 2)];
}

/** The most common increase, once it has been used twice. A single big jump is not a habit. */
function usualStep(sessions: Session[], units: Units): number {
  const counts = new Map<number, number>();
  for (let i = 0; i + 1 < sessions.length; i++) {
    const jump = roundDisplayWeight(sessions[i].weight - sessions[i + 1].weight);
    if (jump > 0) counts.set(jump, (counts.get(jump) ?? 0) + 1);
  }
  const [step] = [...counts].filter(([, count]) => count > 1).sort(([a, x], [b, y]) => y - x || a - b)[0] ?? [];
  return step ?? DEFAULT_STEP[units];
}

function lighterBy(share: number, weight: number, step: number): number {
  const drop = weight * share;
  const grid = drop >= step ? step : FINE_STEP;
  const target = roundDisplayWeight(weight - Math.max(1, Math.round(drop / grid)) * grid);
  return target > 0 ? target : weight;
}

/** The weight from before the latest break, until it has been lifted again. */
function weightToReturnTo(sessions: Session[]): number | null {
  const afterBreak = sessions.findIndex((session, i) => sessions[i + 1] && session.time - sessions[i + 1].time >= BREAK_DAYS * DAY_MS);
  if (afterBreak === -1) return null;
  const target = sessions[afterBreak + 1].weight;
  return sessions.slice(0, afterBreak + 1).every((session) => session.weight < target) ? target : null;
}

function suggest(sessions: Session[], step: number, unit: string, now: number): NextSet | null {
  const [last, previous, older] = sessions;
  if (!last) return null;

  const usual = usualReps(sessions);
  const hit = last.reps >= usual;
  const bodyweight = last.weight === 0;
  const same = { weight: last.weight, reps: bodyweight && hit ? last.reps : usual };
  // Without weight to add, progress is one more rep.
  const up = bodyweight ? { weight: 0, reps: last.reps + 1 } : { weight: roundDisplayWeight(last.weight + step), reps: usual };

  const daysOff = Math.floor((now - last.time) / DAY_MS);
  if (daysOff >= BREAK_DAYS) {
    const share = daysOff > LONG_BREAK_DAYS ? 0.2 : 0.1;
    const lighter = bodyweight
      ? { weight: 0, reps: Math.max(1, Math.round(usual * (1 - share))) }
      : { weight: lighterBy(share, last.weight, step), reps: usual };
    return { ...lighter, reason: `Easing back in: ${Math.floor(daysOff / 7)} weeks since last time` };
  }

  const firstLighter = previous && last.weight < previous.weight && !(older && previous.weight < older.weight);
  if (firstLighter) {
    // What these rules said last time. Following their advice to go lighter is not an off day.
    const advised = suggest(sessions.slice(1), step, unit, last.time);
    if (!advised || advised.weight >= previous.weight) {
      return { weight: previous.weight, reps: usual, reason: `Back to ${previous.weight} ${unit}: last time was lighter than usual` };
    }
  }

  const repeated = previous?.weight === last.weight;
  if (!hit && repeated && previous.reps < usual) {
    const lighter = bodyweight
      ? { weight: 0, reps: Math.max(1, usual - 1) }
      : { weight: last.weight > step ? roundDisplayWeight(last.weight - step) : last.weight, reps: usual };
    return { ...lighter, reason: `One step down: under ${usual} reps twice in a row` };
  }
  if (last.feel === "hard") return { ...same, reason: "Same as last time: you tapped Hard" };
  if (!hit) return { ...same, reason: `Same as last time: you got ${last.reps} of your usual ${usual} reps` };
  if (last.feel === "easy") return { ...up, reason: "One step up: you tapped Easy" };

  const returnTo = weightToReturnTo(sessions);
  if (returnTo !== null) {
    return { weight: Math.min(up.weight, returnTo), reps: usual, reason: `One step up: on the way back to ${returnTo} ${unit}` };
  }

  const target = bodyweight ? last.reps : usual;
  if (repeated && previous.reps >= target && previous.feel !== "hard") {
    return { ...up, reason: `One step up: ${target} reps twice in a row` };
  }
  return { ...same, reason: `Same as last time: get ${same.reps} reps again to move up` };
}

/** What to lift next, from past sessions (newest first). RPE is ignored: most of it was entered out of habit. */
export function suggestNextSet(history: ExerciseSession[], units: Units, now: Date): NextSet | null {
  const sessions = history.map((session): Session => {
    const [first] = workingSets(session);
    return {
      time: Date.parse(session.startTime),
      weight: roundDisplayWeight(kgToDisplayWeight(first.weight, units)),
      reps: first.reps,
      feel: session.feel,
    };
  });
  const next = suggest(sessions, usualStep(sessions, units), weightUnit(units), now.getTime());
  return next && { ...next, weight: displayWeightToKg(next.weight, units) };
}
