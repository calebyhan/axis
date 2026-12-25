import { describe, expect, it } from "vitest";

import type { DeloadAdvice } from "../deload";
import { computeSuggestedWeeklyLoad } from "../volume-recommendation";
import { computeATLCTLTSB, type TrainingLoadPoint } from "../training-load";
import { addDateKeyDays } from "../time-zone";

/** Evenly spread weeks from a Sunday, as the server computes them: fitness starts from zero. */
function buildWeeks(weeklyTL: number[]): TrainingLoadPoint[] {
  return computeATLCTLTSB(weeklyTL.flatMap((total, week) =>
    Array.from({ length: 7 }, (_, day) => ({ date: addDateKeyDays("2026-05-03", week * 7 + day), runTL: total / 7, strengthTL: 0 }))
  ));
}

const noDeload: DeloadAdvice = { recommended: false, reasons: [], weeksSinceEasy: 2 };

describe("computeSuggestedWeeklyLoad", () => {
  it("needs four complete weeks", () => {
    expect(computeSuggestedWeeklyLoad([], null)).toBeNull();
    expect(computeSuggestedWeeklyLoad(buildWeeks([100, 100, 100]), null)).toBeNull();
    expect(computeSuggestedWeeklyLoad(buildWeeks([100, 100, 100, 100]).slice(0, -3), noDeload)).toBeNull();
  });

  it("suggests a little more when training is steady, even early in a new history", () => {
    expect(computeSuggestedWeeklyLoad(buildWeeks([100, 100, 100, 100]), noDeload))
      .toMatchObject({ band: "ramp", baselineWeeklyTL: 100, suggestedWeeklyTL: 105 });
  });

  it("holds steady while load is climbing quickly", () => {
    expect(computeSuggestedWeeklyLoad(buildWeeks([100, 100, 100, 180]), noDeload))
      .toMatchObject({ band: "maintain", suggestedWeeklyTL: 120 });
  });

  it("cuts back and says why when a deload is due", () => {
    const result = computeSuggestedWeeklyLoad(buildWeeks([100, 100, 100, 100]), { recommended: true, reasons: ["2 lifts have stalled."], weeksSinceEasy: 7 })!;
    expect(result).toMatchObject({ band: "deload", suggestedWeeklyTL: 60 });
    expect(result.rationale).toContain("2 lifts have stalled.");
  });

  it("floors the suggested load at a sane minimum", () => {
    expect(computeSuggestedWeeklyLoad(buildWeeks([5, 5, 5, 5]), noDeload)!.suggestedWeeklyTL).toBe(20);
  });
});
