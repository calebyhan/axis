import { describe, expect, it } from "vitest";
import type { ExerciseFeel } from "../exercise-feel";
import { toExerciseSessions } from "../exercise-history";
import { suggestNextSet } from "../next-set";
import { displayWeightToKg, kgToDisplayWeight } from "../units";
import type { Units } from "../../types";

const NOW = new Date("2026-12-28T12:00:00Z");
type Past = { weight: number; reps: number | number[]; feel?: ExerciseFeel; daysAgo?: number; drop?: [number, number] };

/** Newest first, a week apart unless `daysAgo` says otherwise. */
function next(past: Past[], units: Units = "metric") {
  const sessions = toExerciseSessions(past.map(({ weight, reps, feel, daysAgo, drop }, i) => ({
    id: String(i),
    start_time: new Date(NOW.getTime() - (daysAgo ?? (i + 1) * 7) * 86_400_000).toISOString(),
    session_sets: [...[reps].flat().map((r) => [weight, r]), ...(drop ? [drop] : [])]
      .map(([w, r], s) => ({ set_number: s + 1, weight: displayWeightToKg(w, units), reps: r, rpe: 9, feel: feel ?? null }))
      // The database returns sets saved together in any order.
      .reverse(),
  })));
  const result = suggestNextSet(sessions, units, NOW);
  return result && { ...result, weight: Math.round(kgToDisplayWeight(result.weight, units) * 10) / 10 };
}

describe("suggestNextSet", () => {
  it("suggests nothing without history", () => {
    expect(next([])).toBeNull();
  });

  it("repeats a weight that was hit once", () => {
    expect(next([{ weight: 100, reps: 8 }])).toMatchObject({ weight: 100, reps: 8 });
  });

  it("goes up after two hits, or one that felt easy", () => {
    expect(next([{ weight: 100, reps: 8 }, { weight: 100, reps: 8, feel: "good" }])).toMatchObject({ weight: 102.5, reps: 8 });
    expect(next([{ weight: 100, reps: 8, feel: "easy" }])).toMatchObject({ weight: 102.5, reps: 8, reason: "One step up: you tapped Easy" });
  });

  it("stays when it felt hard, and does not count a hard session toward two hits", () => {
    expect(next([{ weight: 100, reps: 8, feel: "hard" }, { weight: 100, reps: 8 }])).toMatchObject({ weight: 100, reason: "Same as last time: you tapped Hard" });
    expect(next([{ weight: 100, reps: 8 }, { weight: 100, reps: 8, feel: "hard" }])).toMatchObject({ weight: 100 });
  });

  it("stays after one miss and steps down after two, still aiming for the usual reps", () => {
    const steady = [{ weight: 97.5, reps: 8 }, { weight: 97.5, reps: 8 }, { weight: 97.5, reps: 8 }];
    expect(next([{ weight: 100, reps: 6 }, ...steady])).toMatchObject({ weight: 100, reps: 8 });
    expect(next([{ weight: 100, reps: 6 }, { weight: 100, reps: 7 }, ...steady])).toMatchObject({ weight: 97.5, reps: 8 });
  });

  it("judges the first set at the heaviest weight, not a drop set or a tired last set", () => {
    const past: Past = { weight: 100, reps: [8, 6, 5], drop: [60, 20] };
    expect(next([past, past])).toMatchObject({ weight: 102.5, reps: 8 });
  });

  it("goes back up after one lighter session, but accepts two in a row", () => {
    const usual = [{ weight: 100, reps: 8 }, { weight: 100, reps: 8 }];
    expect(next([{ weight: 80, reps: 8 }, ...usual])).toMatchObject({ weight: 100, reps: 8 });
    expect(next([{ weight: 80, reps: 8 }, { weight: 90, reps: 8 }, ...usual])).toMatchObject({ weight: 80 });
    expect(next([{ weight: 80, reps: 8 }, { weight: 80, reps: 8 }, ...usual])).toMatchObject({ weight: 82.5 });
  });

  it("does not undo a step down that it suggested", () => {
    const steady = [{ weight: 97.5, reps: 8 }, { weight: 97.5, reps: 8 }, { weight: 97.5, reps: 8 }];
    expect(next([{ weight: 97.5, reps: 8 }, { weight: 100, reps: 6 }, { weight: 100, reps: 6 }, ...steady])).toMatchObject({ weight: 97.5 });
  });

  it.each([[27, 100], [28, 90], [56, 90], [57, 80]])("after %i days off suggests %d", (daysAgo, weight) => {
    expect(next([{ weight: 100, reps: 8, daysAgo }])).toMatchObject({ weight, reps: 8 });
  });

  it("climbs back after a break with every hit, and no further than the old weight", () => {
    const before = [{ weight: 100, reps: 8, daysAgo: 50 }, { weight: 100, reps: 8, daysAgo: 57 }];
    expect(next([{ weight: 90, reps: 8, daysAgo: 3 }, ...before])).toMatchObject({ weight: 92.5 });
    expect(next([{ weight: 99, reps: 8, daysAgo: 3 }, { weight: 90, reps: 8, daysAgo: 10 }, ...before])).toMatchObject({ weight: 100 });
    expect(next([{ weight: 90, reps: 5, daysAgo: 3 }, ...before])).toMatchObject({ weight: 90 });
    expect(next([{ weight: 100, reps: 8, daysAgo: 3 }, { weight: 90, reps: 8, daysAgo: 10 }, ...before])).toMatchObject({ weight: 100 });
  });

  it("uses the exercise's own usual jump once it is a habit", () => {
    expect(next([{ weight: 60, reps: 8, feel: "easy" }, { weight: 50, reps: 8 }, { weight: 40, reps: 8 }])).toMatchObject({ weight: 70 });
    expect(next([{ weight: 60, reps: 8, feel: "easy" }, { weight: 20, reps: 8 }])).toMatchObject({ weight: 62.5 });
  });

  it("works in round numbers of the unit in use", () => {
    expect(next([{ weight: 135, reps: 8, feel: "easy" }], "imperial")).toMatchObject({ weight: 140 });
    expect(next([{ weight: 135, reps: 8, daysAgo: 30 }], "imperial")).toMatchObject({ weight: 120 });
  });

  it("never suggests lifting nothing", () => {
    expect(next([{ weight: 2.5, reps: 8, daysAgo: 100 }])).toMatchObject({ weight: 2.5 });
    expect(next([{ weight: 2.5, reps: 5 }, { weight: 2.5, reps: 5 }, ...Array(4).fill({ weight: 2.5, reps: 8 })])).toMatchObject({ weight: 2.5 });
  });

  it("adds reps instead of weight for bodyweight exercises", () => {
    expect(next([{ weight: 0, reps: 10 }, { weight: 0, reps: 10 }])).toMatchObject({ weight: 0, reps: 11 });
    expect(next([{ weight: 0, reps: 11 }, { weight: 0, reps: 10 }, { weight: 0, reps: 10 }])).toMatchObject({ weight: 0, reps: 11 });
    expect(next([{ weight: 0, reps: 10, daysAgo: 60 }])).toMatchObject({ weight: 0, reps: 8 });
  });
});
