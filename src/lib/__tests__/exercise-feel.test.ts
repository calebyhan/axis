import { describe, expect, it } from "vitest";
import { describeFeel, rpeFor } from "../exercise-feel";
import { workoutSetsError } from "../workout-payload";

describe("rpeFor", () => {
  it("turns an answer into the RPE that load and stall calculations use", () => {
    expect([rpeFor("easy"), rpeFor("good"), rpeFor("hard")]).toEqual([6, 7, 9]);
  });

  it("counts a skipped answer as Good", () => {
    expect(rpeFor(null)).toBe(7);
    expect(rpeFor(undefined, null)).toBe(7);
  });

  it("keeps an RPE logged before the question existed, unless it is answered now", () => {
    expect(rpeFor(null, 8.5)).toBe(8.5);
    expect(rpeFor("easy", 8.5)).toBe(6);
  });
});

describe("describeFeel", () => {
  it("shows the answer, then an old RPE, and nothing for the default", () => {
    expect(describeFeel("hard", 9)).toBe("Hard");
    expect(describeFeel(null, 8)).toBe("RPE 8");
    expect(describeFeel(null, 7)).toBeNull();
    expect(describeFeel(null, null)).toBeNull();
  });
});

describe("workoutSetsError", () => {
  const set = { exercise_id: "bench", set_number: 1, reps: 5, weight: 100, rpe: 7 };

  it("accepts sets with an answer, without one, and queued before the question existed", () => {
    expect(workoutSetsError([{ ...set, feel: "hard" }, { ...set, feel: null }, set])).toBeNull();
  });

  it("rejects an unknown answer", () => {
    expect(workoutSetsError([{ ...set, feel: "brutal" as "hard" }])).not.toBeNull();
  });
});
