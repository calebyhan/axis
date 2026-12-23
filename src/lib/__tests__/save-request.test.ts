import { afterEach, describe, expect, it, vi } from "vitest";
import { withSaveErrors } from "@/lib/save-request";

afterEach(() => vi.restoreAllMocks());

describe("withSaveErrors", () => {
  it("passes the server's result through", async () => {
    const result = { activityId: "a", error: null };
    expect(await withSaveErrors(async () => result, "offline")).toBe(result);
  });

  it("turns a dropped connection into an error the form can show", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await withSaveErrors(async () => { throw new TypeError("Failed to fetch"); }, "offline");
    expect(result).toEqual({ error: "offline" });
  });
});
