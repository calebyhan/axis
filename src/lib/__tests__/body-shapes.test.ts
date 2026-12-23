import { describe, expect, it } from "vitest";
import { BACK_MUSCLES, FRONT_MUSCLES } from "@/components/heatmap/bodyShapes";
import { MUSCLE_GROUPS } from "@/types";

describe("body shapes", () => {
  it("draws every muscle group on at least one side", () => {
    const drawn = new Set([...FRONT_MUSCLES, ...BACK_MUSCLES].map((shape) => shape.muscle));
    expect(MUSCLE_GROUPS.filter((muscle) => !drawn.has(muscle))).toEqual([]);
  });

  it.each([["front", FRONT_MUSCLES], ["back", BACK_MUSCLES]])("lists each muscle once on the %s", (_side, shapes) => {
    const muscles = shapes.map((shape) => shape.muscle);
    expect(new Set(muscles).size).toBe(muscles.length);
    expect(shapes.every((shape) => shape.paths.length > 0)).toBe(true);
  });

  it("keeps every shape on the left half, which is mirrored at render time", () => {
    for (const shape of [...FRONT_MUSCLES, ...BACK_MUSCLES]) {
      for (const path of shape.paths) {
        const numbers = (path.match(/-?[\d.]+/g) ?? []).map(Number);
        const xs = numbers.filter((_, index) => index % 2 === 0);
        expect(Math.max(...xs)).toBeLessThanOrEqual(100);
      }
    }
  });
});
