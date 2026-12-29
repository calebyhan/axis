import { describe, expect, it } from "vitest";
import { e1rmTrend } from "../e1rm-trend";
import type { ExerciseSession } from "../exercise-history";

/** Single reps, so the estimated 1RM is the weight itself. */
function session(day: number, weight: number, drop?: { weight: number; e1rm: number }): ExerciseSession {
  const sets = [{ setNumber: 1, reps: 1, weight, rpe: 7, e1rm: weight }];
  if (drop) sets.push({ setNumber: 2, reps: 30, rpe: 7, ...drop });
  return { activityId: String(day), startTime: new Date(Date.UTC(2026, 0, 1 + day)).toISOString(), feel: null, sets };
}

const trend = (sessions: ExerciseSession[]) => e1rmTrend(sessions).map((point) => point.trend);

describe("e1rmTrend", () => {
  it("shows dots only until there are three sessions", () => {
    expect(trend([session(0, 100), session(7, 102)])).toEqual([null, null]);
  });

  it("averages the best three of the last five, so two bad days do not move it", () => {
    expect(trend([session(0, 100), session(7, 100), session(14, 100), session(21, 70), session(28, 80)])).toEqual([null, null, 100, 100, 100]);
  });

  it("starts over after four weeks off", () => {
    expect(trend([session(0, 100), session(7, 100), session(14, 100), session(42, 80), session(49, 80), session(56, 80)]))
      .toEqual([null, null, 100, null, null, 80]);
  });

  it("ignores drop sets and sorts by date", () => {
    expect(e1rmTrend([session(7, 100, { weight: 60, e1rm: 120 }), session(0, 90)]).map((point) => point.e1rm)).toEqual([90, 100]);
  });
});
