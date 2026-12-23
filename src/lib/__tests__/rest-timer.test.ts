import { describe, expect, it } from "vitest";
import { clampRestTarget, getRestStatus, REST_OVERTIME_LIMIT_SECONDS } from "@/lib/rest-timer";

const START = Date.parse("2026-12-22T15:00:00Z");
const after = (seconds: number) => START + seconds * 1000;

describe("getRestStatus", () => {
  it("counts down from the target", () => {
    expect(getRestStatus(START, 120, START)).toEqual({ remainingSeconds: 120, done: false });
    expect(getRestStatus(START, 120, after(45))).toEqual({ remainingSeconds: 75, done: false });
  });

  it("is still correct after the phone was locked past the end", () => {
    expect(getRestStatus(START, 120, after(150))).toEqual({ remainingSeconds: 0, done: true });
  });

  it("goes away when there is no rest or it ended long ago", () => {
    expect(getRestStatus(null, 120, START)).toBeNull();
    expect(getRestStatus(undefined, 120, START)).toBeNull();
    expect(getRestStatus(START, 120, after(120 + REST_OVERTIME_LIMIT_SECONDS + 1))).toBeNull();
  });

  it("does not exceed the target if the clock moves backwards", () => {
    expect(getRestStatus(START, 120, after(-30))).toEqual({ remainingSeconds: 120, done: false });
  });
});

describe("clampRestTarget", () => {
  it("keeps targets usable and ignores corrupt stored values", () => {
    expect(clampRestTarget(0)).toBe(15);
    expect(clampRestTarget(5000)).toBe(600);
    expect(clampRestTarget(NaN)).toBe(120);
  });
});
