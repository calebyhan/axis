import { describe, expect, it } from "vitest";
import { recentExerciseIds } from "../recent-exercises";

const workout = (...ids: string[]) => ({ session_sets: ids.map((exercise_id) => ({ exercise_id })) });

describe("recentExerciseIds", () => {
  it("lists the latest workout first, regulars before one-offs, each once", () => {
    expect(recentExerciseIds([workout("fly", "bench", "bench"), workout("squat"), workout("bench", "row")])).toEqual(["bench", "fly", "squat", "row"]);
  });
});
