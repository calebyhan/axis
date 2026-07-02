import { describe, expect, it } from "vitest";
import { buildActivityStreak, buildCalendarActiveDays } from "../calendar";

describe("buildCalendarActiveDays", () => {
  it("uses server-provided activity date keys instead of recalculating from runtime local time", () => {
    const activeDays = buildCalendarActiveDays(
      [
        {
          start_time: "2026-05-14T01:00:00.000Z",
          type: "manual_run",
          date: "2026-05-13",
        },
      ],
      [],
      new Date(2026, 4, 14)
    );

    expect(activeDays.get("2026-05-13")).toBe(1);
    expect(activeDays.has("2026-05-14")).toBe(false);
  });

  it("applies planned rest slots per calendar date", () => {
    const activeDays = buildCalendarActiveDays(
      [
        {
          start_time: "2026-05-13T12:00:00.000Z",
          type: "manual_run",
          date: "2026-05-13",
        },
      ],
      [
        {
          date: "2026-05-13",
          hasWorkoutSlot: true,
          hasCardioSlot: true,
          workoutSatisfiedByRest: true,
          cardioSatisfiedByRest: false,
        },
      ],
      new Date(2026, 4, 18)
    );

    expect(activeDays.get("2026-05-13")).toBe(2);
  });

  it("keeps streaks alive through planned rest days in previous weeks", () => {
    const streak = buildActivityStreak(
      [
        { start_time: "2026-05-19T12:00:00.000Z", type: "workout", date: "2026-05-19" },
        { start_time: "2026-05-18T12:00:00.000Z", type: "workout", date: "2026-05-18" },
        { start_time: "2026-05-17T12:00:00.000Z", type: "workout", date: "2026-05-17" },
        { start_time: "2026-05-15T12:00:00.000Z", type: "workout", date: "2026-05-15" },
      ],
      [
        {
          date: "2026-05-16",
          hasWorkoutSlot: true,
          hasCardioSlot: false,
          workoutSatisfiedByRest: true,
          cardioSatisfiedByRest: false,
        },
      ],
      new Date(2026, 4, 19)
    );

    expect(streak).toBe(5);
  });

  it("keeps streaks alive through skipped days in previous weeks", () => {
    const streak = buildActivityStreak(
      [
        { start_time: "2026-05-19T12:00:00.000Z", type: "workout", date: "2026-05-19" },
        { start_time: "2026-05-18T12:00:00.000Z", type: "workout", date: "2026-05-18" },
        { start_time: "2026-05-17T12:00:00.000Z", type: "workout", date: "2026-05-17" },
      ],
      [
        {
          date: "2026-05-16",
          hasWorkoutSlot: true,
          hasCardioSlot: false,
          workoutSatisfiedByRest: true,
          cardioSatisfiedByRest: false,
        },
      ],
      new Date(2026, 4, 19)
    );

    expect(streak).toBe(4);
  });

  it("does not carry a day-of-week plan across dates it wasn't computed for", () => {
    const streak = buildActivityStreak(
      [{ start_time: "2026-05-19T12:00:00.000Z", type: "workout", date: "2026-05-19" }],
      [
        {
          date: "2026-05-19",
          hasWorkoutSlot: true,
          hasCardioSlot: false,
          workoutSatisfiedByRest: false,
          cardioSatisfiedByRest: false,
        },
      ],
      new Date(2026, 4, 19)
    );

    expect(streak).toBe(1);
  });
});
