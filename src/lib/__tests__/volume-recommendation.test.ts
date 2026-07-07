import { describe, expect, it } from "vitest";

import { computeSuggestedWeeklyLoad } from "../volume-recommendation";
import type { TrainingLoadPoint } from "../training-load";
import { addDateKeyDays } from "../time-zone";

function buildWeeks(
  weeklyTL: number[],
  {
    startDate = "2026-05-03",
    startATL,
    startCTL,
    tsbOverride,
    ctlOverride,
  }: { startDate?: string; startATL?: number; startCTL?: number; tsbOverride?: number; ctlOverride?: number } = {}
): TrainingLoadPoint[] {
  const points: TrainingLoadPoint[] = [];
  // Seed ATL/CTL at steady state for the first week's daily load, so the EWMA
  // isn't still ramping up from zero (which would distort TSB/ACWR).
  const seedDailyTL = weeklyTL[0] / 7;
  let atl = startATL ?? seedDailyTL;
  let ctl = startCTL ?? seedDailyTL;
  let date = startDate; // a Sunday, matching startOfWeekDateKey's week start

  for (const weekTotal of weeklyTL) {
    const dailyTL = weekTotal / 7;
    for (let i = 0; i < 7; i++) {
      atl = atl * (1 - 1 / 7) + dailyTL * (1 / 7);
      ctl = ctl * (1 - 1 / 42) + dailyTL * (1 / 42);
      points.push({ date, atl, ctl, tsb: ctl - atl, dailyTL });
      date = addDateKeyDays(date, 1);
    }
  }

  if (tsbOverride !== undefined || ctlOverride !== undefined) {
    const last = points[points.length - 1];
    const newCtl = ctlOverride ?? last.ctl;
    const newTsb = tsbOverride ?? last.tsb;
    points[points.length - 1] = { ...last, ctl: newCtl, tsb: newTsb, atl: newCtl - newTsb };
  }

  return points;
}

describe("computeSuggestedWeeklyLoad", () => {
  it("returns null when there are no data points", () => {
    expect(computeSuggestedWeeklyLoad([])).toBeNull();
  });

  it("returns null when there are fewer than 4 complete weeks", () => {
    const points = buildWeeks([100, 100, 100]);
    expect(computeSuggestedWeeklyLoad(points)).toBeNull();
  });

  it("ignores an incomplete trailing week when checking for enough data", () => {
    const points = buildWeeks([100, 100, 100, 100]);
    // drop the last 3 days so the most recent week is incomplete
    const trimmed = points.slice(0, points.length - 3);
    expect(computeSuggestedWeeklyLoad(trimmed)).toBeNull();
  });

  it("recommends a ramp when fitness/fatigue are in a healthy range", () => {
    const points = buildWeeks([100, 100, 100, 100]);
    const result = computeSuggestedWeeklyLoad(points);
    expect(result).not.toBeNull();
    expect(result!.band).toBe("ramp");
    expect(result!.baselineWeeklyTL).toBeCloseTo(100, 0);
    expect(result!.suggestedWeeklyTL).toBeGreaterThan(result!.baselineWeeklyTL);
  });

  it("recommends maintaining volume when TSB is moderately negative", () => {
    const points = buildWeeks([100, 100, 100, 100], { tsbOverride: -15, ctlOverride: 50 });
    const result = computeSuggestedWeeklyLoad(points)!;
    expect(result.band).toBe("maintain");
    expect(result.suggestedWeeklyTL).toBe(result.baselineWeeklyTL);
  });

  it("recommends a deload when ACWR indicates overreaching", () => {
    const points = buildWeeks([100, 100, 100, 100], { ctlOverride: 40, tsbOverride: -25 });
    const result = computeSuggestedWeeklyLoad(points)!;
    expect(result.band).toBe("deload");
    expect(result.suggestedWeeklyTL).toBeLessThan(result.baselineWeeklyTL);
  });

  it("floors the suggested load at a sane minimum", () => {
    const points = buildWeeks([5, 5, 5, 5], { ctlOverride: 3, tsbOverride: -25 });
    const result = computeSuggestedWeeklyLoad(points)!;
    expect(result.suggestedWeeklyTL).toBeGreaterThanOrEqual(20);
  });
});
