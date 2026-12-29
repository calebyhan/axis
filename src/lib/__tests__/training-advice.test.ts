import { describe, expect, it } from "vitest";
import { detectStall, effortScore, type LiftSession } from "@/lib/lift-progress";
import { detectDeload } from "@/lib/deload";
import { addDateKeyDays } from "@/lib/time-zone";
import { computeATLCTLTSB } from "@/lib/training-load";

const NOW = new Date("2026-12-25T12:00:00Z");

/** One session every `gapDays`, the last one two days ago. */
function sessions(scores: number[], gapDays = 7): LiftSession[] {
  return scores.map((score, i) => ({
    startTime: new Date(NOW.getTime() - (2 + (scores.length - 1 - i) * gapDays) * 86_400_000).toISOString(),
    score,
  }));
}

describe("detectStall", () => {
  it("flags a lift that has not improved for several sessions and weeks", () => {
    expect(detectStall(sessions([90, 95, 100, 100, 99, 100, 100]), NOW)).toEqual({ sessions: 4, days: 28, slipping: false });
  });

  it("notices when the lift is going backwards", () => {
    expect(detectStall(sessions([90, 100, 99, 96, 93, 92]), NOW)).toMatchObject({ slipping: true });
  });

  it("stays quiet while the lift is improving, even slowly", () => {
    expect(detectStall(sessions([100, 100.3, 100.6, 100.9, 101.2, 101.5, 101.8]), NOW)).toBeNull();
  });

  it("needs both enough sessions and enough time", () => {
    expect(detectStall(sessions([95, 100, 100, 100]), NOW)).toBeNull();
    expect(detectStall(sessions([90, 95, 100, 100, 100, 100, 100], 3), NOW)).toBeNull();
  });

  it("ignores lifts no longer trained, bodyweight-only lifts, and the return from a break", () => {
    const old = sessions([95, 100, 100, 100, 100, 100]).map((s) => ({ ...s, startTime: new Date(Date.parse(s.startTime) - 40 * 86_400_000).toISOString() }));
    expect(detectStall(old, NOW)).toBeNull();
    expect(detectStall(sessions([0, 0, 0, 0, 0, 0]), NOW)).toBeNull();

    const [first, second, ...rest] = sessions([100, 110, 90, 94, 97, 100, 103]);
    const early = [first, second].map((s) => ({ ...s, startTime: new Date(Date.parse(s.startTime) - 60 * 86_400_000).toISOString() }));
    expect(detectStall([...early, ...rest], NOW)).toBeNull();
  });

  it("counts the same set at a lower effort as progress", () => {
    expect(effortScore(100, 5, "good")).toBeGreaterThan(effortScore(100, 5, "hard"));
  });
});

/** Full weeks of evenly spread load, starting on a Sunday and ending on a Saturday. */
function weeks(totals: number[]) {
  const start = "2026-05-03";
  return computeATLCTLTSB(totals.flatMap((total, w) =>
    Array.from({ length: 7 }, (_, d) => ({ date: addDateKeyDays(start, w * 7 + d), runTL: total / 7, strengthTL: 0 }))
  ));
}
const steady = (count: number, total = 300) => Array<number>(count).fill(total);

describe("detectDeload", () => {
  it("says nothing without a month of training", () => {
    expect(detectDeload(weeks(steady(3)), 0)).toBeNull();
  });

  it("does not mistake a new history for fatigue", () => {
    // Fitness starts from zero, so form looks deeply negative for the first weeks.
    const points = weeks(steady(5, 1400));
    expect(points[points.length - 1].tsb).toBeLessThan(-20);
    expect(detectDeload(points, 0)).toMatchObject({ recommended: false });
  });

  it("recommends one after a sudden jump in load", () => {
    const advice = detectDeload(weeks([...steady(12), 700]), 0)!;
    expect(advice.recommended).toBe(true);
    expect(advice.reasons[0]).toMatch(/last 7 days/);
  });

  it("does not treat a normal week after time off as a jump", () => {
    const back = weeks([...steady(12), 0, 0, 300]);
    expect(detectDeload(back, 0)).toMatchObject({ recommended: false, weeksSinceEasy: 1 });
  });

  it("recommends one when a long block coincides with stalled lifts", () => {
    const block = weeks([...steady(6), 100, ...steady(7)]);
    expect(detectDeload(block, 0)).toMatchObject({ recommended: false, weeksSinceEasy: 7 });
    const advice = detectDeload(block, 2)!;
    expect(advice.recommended).toBe(true);
    expect(advice.reasons).toEqual(["It's been 7 weeks since an easier week.", "2 lifts have stalled."]);
  });

  it("stops recommending once an easier week is done", () => {
    expect(detectDeload(weeks([...steady(10), 120]), 3)).toMatchObject({ recommended: false, weeksSinceEasy: 0 });
  });
});
