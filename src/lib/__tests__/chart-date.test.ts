import { describe, expect, it } from "vitest";
import { formatChartDate } from "@/components/stats/chartTheme";

describe("formatChartDate", () => {
  it("shortens date keys without shifting the day across timezones", () => {
    expect(formatChartDate("2026-12-05")).toBe("Dec 5");
    expect(formatChartDate("2026-01-01")).toBe("Jan 1");
  });

  it("leaves labels that are not date keys alone", () => {
    expect(formatChartDate("Dec 10")).toBe("Dec 10");
    expect(formatChartDate(12)).toBe("12");
  });
});
