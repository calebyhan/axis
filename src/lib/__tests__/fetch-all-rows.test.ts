import { describe, expect, it, vi } from "vitest";
import { fetchAllRows, MAX_ROWS_PER_REQUEST } from "@/lib/supabase/fetch-all-rows";

/** Mimics PostgREST: never returns more than MAX_ROWS_PER_REQUEST rows, whatever is asked for. */
function fakeTable(total: number, failFrom = Infinity) {
  const rows = Array.from({ length: total }, (_, id) => ({ id }));
  const range = vi.fn(async (from: number, to: number) =>
    from >= failFrom
      ? { data: null, error: { message: "boom" } }
      : { data: rows.slice(from, Math.min(to + 1, from + MAX_ROWS_PER_REQUEST)), error: null }
  );
  return { rows, range };
}

describe("fetchAllRows", () => {
  it("returns every row when a table is larger than one response", async () => {
    const { rows, range } = fakeTable(MAX_ROWS_PER_REQUEST * 2 + 5);
    const result = await fetchAllRows(() => ({ range }));

    expect(result.error).toBeNull();
    expect(result.data).toEqual(rows);
    expect(range).toHaveBeenCalledTimes(3);
  });

  it("makes a single request when everything fits in one response", async () => {
    const { range } = fakeTable(12);
    const result = await fetchAllRows(() => ({ range }));

    expect(result.data).toHaveLength(12);
    expect(range).toHaveBeenCalledTimes(1);
  });

  it("does not drop or repeat rows when the total is an exact multiple of the page size", async () => {
    const { rows, range } = fakeTable(MAX_ROWS_PER_REQUEST);
    expect((await fetchAllRows(() => ({ range }))).data).toEqual(rows);
  });

  it("reports an error instead of returning a partial result", async () => {
    const { range } = fakeTable(MAX_ROWS_PER_REQUEST * 2, MAX_ROWS_PER_REQUEST);
    expect(await fetchAllRows(() => ({ range }))).toEqual({ data: null, error: { message: "boom" } });
  });
});
