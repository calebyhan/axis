import { describe, expect, it } from "vitest";
import { effectiveSessionDayType, resolveSavedDayType } from "@/lib/session-day-type";
import type { DayType, MuscleGroup } from "@/types";

function dayType(id: string, muscleFocus: MuscleGroup[]): DayType {
  return { id, name: id, category: "strength", muscle_focus: muscleFocus };
}

const PUSH = dayType("push", ["chest", "front_delt", "triceps"]);
const PULL = dayType("pull", ["upper_back", "lats", "biceps", "rear_delt"]);
const LEGS = dayType("legs", ["quads", "hamstrings", "glutes", "calves"]);
const ALL = [PUSH, PULL, LEGS];

describe("effectiveSessionDayType", () => {
  it("uses the scheduled day type when nothing was picked", () => {
    expect(effectiveSessionDayType({ dayType: PULL })).toBe(PULL);
    expect(effectiveSessionDayType({ dayType: PULL, dayTypeOverride: null })).toBe(PULL);
  });

  it("prefers the picked day type over the schedule", () => {
    expect(effectiveSessionDayType({ dayType: PULL, dayTypeOverride: PUSH })).toBe(PUSH);
  });

  it("supports picking a type on a day with no plan", () => {
    expect(effectiveSessionDayType({ dayType: null, dayTypeOverride: PUSH })).toBe(PUSH);
    expect(effectiveSessionDayType({ dayType: null })).toBeNull();
  });
});

describe("resolveSavedDayType", () => {
  it("saves the picked type even when the worked muscles suggest another", () => {
    expect(resolveSavedDayType({ dayType: LEGS, dayTypeOverride: PUSH }, ["lats", "biceps"], ALL)).toBe(PUSH);
  });

  it("infers from worked muscles when nothing was picked", () => {
    expect(resolveSavedDayType({ dayType: LEGS }, ["chest", "triceps"], ALL)).toBe(PUSH);
    expect(resolveSavedDayType({ dayType: null }, ["lats", "biceps"], ALL)).toBe(PULL);
  });

  it("falls back to the schedule when the overlap is too weak to infer", () => {
    expect(resolveSavedDayType({ dayType: LEGS }, ["abs"], ALL)).toBe(LEGS);
    expect(resolveSavedDayType({ dayType: LEGS }, ["lats"], ALL)).toBe(LEGS);
  });

  it("falls back to the schedule when day types failed to load", () => {
    expect(resolveSavedDayType({ dayType: LEGS }, ["chest"], [])).toBe(LEGS);
  });
});
