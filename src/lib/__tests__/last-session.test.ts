import { describe, expect, it } from "vitest";

import {
  muscleFocusMatchScore,
  selectLastSameTypeSession,
  type LastSessionSetRow,
} from "../last-session";
import type { MuscleGroup } from "@/types";

function row(overrides: {
  activityId: string;
  startTime: string;
  dayTypeId?: string | null;
  exerciseId: string;
  exerciseName?: string;
  primaryMuscles?: MuscleGroup[];
  setNumber: number;
  reps: number;
  weight: number;
  rpe?: number | null;
  createdAt?: string;
}): LastSessionSetRow {
  return {
    set_number: overrides.setNumber,
    reps: overrides.reps,
    weight: overrides.weight,
    rpe: overrides.rpe === undefined ? 8 : overrides.rpe,
    created_at: overrides.createdAt ?? `${overrides.startTime}-${overrides.setNumber}`,
    exercise_id: overrides.exerciseId,
    activities: {
      id: overrides.activityId,
      start_time: overrides.startTime,
      day_type_id: overrides.dayTypeId ?? null,
    },
    exercises: {
      name: overrides.exerciseName ?? overrides.exerciseId,
      primary_muscles: overrides.primaryMuscles ?? ["chest"],
    },
  };
}

const PUSH_FOCUS: MuscleGroup[] = ["chest", "front_delt", "triceps"];

describe("muscleFocusMatchScore", () => {
  it("scores the share of focus muscles that were worked", () => {
    expect(muscleFocusMatchScore(PUSH_FOCUS, ["chest", "triceps"])).toBeCloseTo(2 / 3);
  });

  it("ignores worked muscles outside the focus", () => {
    expect(muscleFocusMatchScore(PUSH_FOCUS, ["chest", "quads", "glutes"])).toBeCloseTo(1 / 3);
  });

  it("never matches an empty or missing focus", () => {
    expect(muscleFocusMatchScore([], ["chest"])).toBe(0);
    expect(muscleFocusMatchScore(null, ["chest"])).toBe(0);
  });
});

describe("selectLastSameTypeSession", () => {
  it("returns null when there is no history", () => {
    expect(selectLastSameTypeSession([], { dayTypeId: "push", muscleFocus: PUSH_FOCUS })).toBeNull();
  });

  it("picks the most recent session with a matching day type", () => {
    const summary = selectLastSameTypeSession(
      [
        row({ activityId: "old-push", startTime: "2026-07-10T17:00:00Z", dayTypeId: "push", exerciseId: "bench", setNumber: 1, reps: 5, weight: 80 }),
        row({ activityId: "pull", startTime: "2026-07-22T17:00:00Z", dayTypeId: "pull", exerciseId: "row", setNumber: 1, reps: 8, weight: 60 }),
        row({ activityId: "recent-push", startTime: "2026-07-20T17:00:00Z", dayTypeId: "push", exerciseId: "bench", setNumber: 1, reps: 5, weight: 85 }),
      ],
      { dayTypeId: "push", muscleFocus: PUSH_FOCUS }
    );

    expect(summary?.activityId).toBe("recent-push");
    expect(summary?.matchedBy).toBe("day_type");
    expect(summary?.startTime).toBe("2026-07-20T17:00:00Z");
  });

  it("skips more recent sessions of a different day type", () => {
    const summary = selectLastSameTypeSession(
      [
        row({ activityId: "legs", startTime: "2026-07-29T17:00:00Z", dayTypeId: "legs", exerciseId: "squat", primaryMuscles: ["quads"], setNumber: 1, reps: 5, weight: 100 }),
        row({ activityId: "push", startTime: "2026-07-24T17:00:00Z", dayTypeId: "push", exerciseId: "bench", setNumber: 1, reps: 5, weight: 85 }),
      ],
      { dayTypeId: "push", muscleFocus: PUSH_FOCUS }
    );

    expect(summary?.activityId).toBe("push");
  });

  it("falls back to muscle focus overlap when no session carries the day type", () => {
    const summary = selectLastSameTypeSession(
      [
        row({ activityId: "untagged-push", startTime: "2026-07-24T17:00:00Z", dayTypeId: null, exerciseId: "bench", primaryMuscles: ["chest", "triceps"], setNumber: 1, reps: 5, weight: 85 }),
      ],
      { dayTypeId: "push", muscleFocus: PUSH_FOCUS }
    );

    expect(summary?.activityId).toBe("untagged-push");
    expect(summary?.matchedBy).toBe("muscle_focus");
  });

  it("prefers a day type match over a more recent muscle focus match", () => {
    const summary = selectLastSameTypeSession(
      [
        row({ activityId: "untagged-push", startTime: "2026-07-28T17:00:00Z", dayTypeId: null, exerciseId: "bench", primaryMuscles: ["chest", "triceps"], setNumber: 1, reps: 5, weight: 85 }),
        row({ activityId: "tagged-push", startTime: "2026-07-21T17:00:00Z", dayTypeId: "push", exerciseId: "bench", setNumber: 1, reps: 5, weight: 82.5 }),
      ],
      { dayTypeId: "push", muscleFocus: PUSH_FOCUS }
    );

    expect(summary?.activityId).toBe("tagged-push");
    expect(summary?.matchedBy).toBe("day_type");
  });

  it("ignores sessions below the muscle focus threshold", () => {
    const summary = selectLastSameTypeSession(
      [
        row({ activityId: "legs", startTime: "2026-07-28T17:00:00Z", dayTypeId: null, exerciseId: "squat", primaryMuscles: ["quads", "glutes"], setNumber: 1, reps: 5, weight: 100 }),
      ],
      { dayTypeId: "push", muscleFocus: PUSH_FOCUS }
    );

    expect(summary).toBeNull();
  });

  it("returns null when the target has neither a day type nor a focus", () => {
    const summary = selectLastSameTypeSession(
      [row({ activityId: "push", startTime: "2026-07-28T17:00:00Z", dayTypeId: "push", exerciseId: "bench", setNumber: 1, reps: 5, weight: 85 })],
      { dayTypeId: null, muscleFocus: null }
    );

    expect(summary).toBeNull();
  });

  it("summarizes set counts and the heaviest e1RM set per exercise", () => {
    const summary = selectLastSameTypeSession(
      [
        row({ activityId: "push", startTime: "2026-07-28T17:00:00Z", dayTypeId: "push", exerciseId: "bench", exerciseName: "Bench Press", setNumber: 1, reps: 8, weight: 70, createdAt: "2026-07-28T17:05:00Z" }),
        row({ activityId: "push", startTime: "2026-07-28T17:00:00Z", dayTypeId: "push", exerciseId: "bench", exerciseName: "Bench Press", setNumber: 2, reps: 5, weight: 85, createdAt: "2026-07-28T17:09:00Z" }),
        row({ activityId: "push", startTime: "2026-07-28T17:00:00Z", dayTypeId: "push", exerciseId: "bench", exerciseName: "Bench Press", setNumber: 3, reps: 5, weight: 80, createdAt: "2026-07-28T17:13:00Z" }),
        row({ activityId: "push", startTime: "2026-07-28T17:00:00Z", dayTypeId: "push", exerciseId: "ohp", exerciseName: "Overhead Press", setNumber: 1, reps: 6, weight: 50, createdAt: "2026-07-28T17:20:00Z" }),
      ],
      { dayTypeId: "push", muscleFocus: PUSH_FOCUS }
    );

    expect(summary?.exercises).toHaveLength(2);

    const [bench, ohp] = summary!.exercises;
    expect(bench.name).toBe("Bench Press");
    expect(bench.setCount).toBe(3);
    expect(bench.topSet.weight).toBe(85);
    expect(bench.topSet.reps).toBe(5);
    expect(bench.sets.map((set) => set.setNumber)).toEqual([1, 2, 3]);

    expect(ohp.exerciseId).toBe("ohp");
    expect(ohp.setCount).toBe(1);
  });

  it("orders exercises by when they were logged, not by set number", () => {
    const summary = selectLastSameTypeSession(
      [
        row({ activityId: "push", startTime: "2026-07-28T17:00:00Z", dayTypeId: "push", exerciseId: "ohp", setNumber: 1, reps: 6, weight: 50, createdAt: "2026-07-28T17:30:00Z" }),
        row({ activityId: "push", startTime: "2026-07-28T17:00:00Z", dayTypeId: "push", exerciseId: "bench", setNumber: 1, reps: 5, weight: 85, createdAt: "2026-07-28T17:05:00Z" }),
      ],
      { dayTypeId: "push", muscleFocus: PUSH_FOCUS }
    );

    expect(summary?.exercises.map((exercise) => exercise.exerciseId)).toEqual(["bench", "ohp"]);
  });

  it("keeps a null rpe rather than coercing it to a number", () => {
    const summary = selectLastSameTypeSession(
      [row({ activityId: "push", startTime: "2026-07-28T17:00:00Z", dayTypeId: "push", exerciseId: "bench", setNumber: 1, reps: 5, weight: 85, rpe: null })],
      { dayTypeId: "push", muscleFocus: PUSH_FOCUS }
    );

    expect(summary?.exercises[0].topSet.rpe).toBeNull();
  });

  it("drops rows whose activity relation is missing", () => {
    const orphan: LastSessionSetRow = {
      set_number: 1,
      reps: 5,
      weight: 85,
      rpe: 8,
      created_at: "2026-07-28T17:05:00Z",
      exercise_id: "bench",
      activities: null,
      exercises: { name: "Bench Press", primary_muscles: ["chest"] },
    };

    expect(selectLastSameTypeSession([orphan], { dayTypeId: "push", muscleFocus: PUSH_FOCUS })).toBeNull();
  });
});
