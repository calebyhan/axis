import { describe, expect, it } from "vitest";
import { localTimeStr, parseLocalDateTime } from "../dates";
import { manualRunError, manualRunRow, type ManualRun } from "../manual-run";

const NOW = new Date("2026-12-28T12:00:00Z");
const run: ManualRun = { start_time: "2026-12-20T07:30:00Z", duration: 1800, distance: 5000, suffer_score: 100, notes: null };

describe("manualRunError", () => {
  it("accepts earlier runs, and a phone clock that is slightly ahead", () => {
    expect(manualRunError(run, NOW)).toBeNull();
    expect(manualRunError({ ...run, start_time: "2026-12-28T12:02:00Z" }, NOW)).toBeNull();
  });

  it.each([
    [{ start_time: "2026-12-29T07:30:00Z" }], [{ start_time: "" }], [{ duration: 0 }], [{ distance: 0 }], [{ suffer_score: 500 }],
  ])("rejects %o", (change) => {
    expect(manualRunError({ ...run, ...change }, NOW)).not.toBeNull();
  });
});

describe("manualRunRow", () => {
  it("keeps only the columns a person fills in", () => {
    const sent = { ...run, notes: "  ", user_id: "someone else" };
    expect(manualRunRow(sent)).toEqual({ ...run, start_time: "2026-12-20T07:30:00.000Z" });
  });
});

describe("parseLocalDateTime", () => {
  it("reads input values back to the same minute", () => {
    const date = parseLocalDateTime("2026-12-20", "07:30")!;
    expect([date.getFullYear(), date.getMonth(), date.getDate(), localTimeStr(date)]).toEqual([2026, 11, 20, "07:30"]);
    expect(parseLocalDateTime("", "07:30")).toBeNull();
    expect(parseLocalDateTime("2026-12-20", "")).toBeNull();
  });
});
