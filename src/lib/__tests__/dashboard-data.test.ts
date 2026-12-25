import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  requests: [] as string[],
  failing: new Set<string>(),
  memo: new Map<unknown, unknown>(),
  reads: new Map<string, unknown>(),
}));

function valueAt(row: Row, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => (value as Row | undefined)?.[key], row);
}

/** Dates and instants are compared as times, everything else as is. */
function comparable(value: unknown): number | string {
  const time = typeof value === "string" && /^\d{4}-\d\d-\d\d/.test(value) ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? String(value) : time;
}

function fakeQuery(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let inserts: Row[] | null = null;
  let single = false;
  let url = table;
  let hasSignal = false;

  function run() {
    db.requests.push(`${inserts ? "write" : "read"} ${table}`);
    if (db.failing.has(table)) return { data: null, error: { message: "boom" } };
    const rows = (db.tables[table] ??= []);
    if (inserts) {
      rows.push(...inserts.map((row, i) => ({ id: `${table}-${rows.length + i}`, ...row })));
      return { data: null, error: null };
    }
    // During a page render React answers a repeated identical read from memory, unless it has a signal.
    if (!hasSignal && db.reads.has(url)) return db.reads.get(url);
    const matches = rows.filter((row) => filters.every((filter) => filter(row)));
    const result = { data: single ? matches[0] ?? null : matches, error: null };
    db.reads.set(url, result);
    return result;
  }

  const where = (filter: (row: Row) => boolean, key = "") => { url += key; filters.push(filter); return query; };
  const query = {
    select: (columns = "*") => { url += `?${columns}`; return query; },
    abortSignal: () => { hasSignal = true; return query; },
    order: () => query,
    range: () => query,
    upsert: (rows: Row[]) => { inserts = rows; return query; },
    eq: (column: string, value: unknown) => where((row) => valueAt(row, column) === value, `&eq.${column}.${value}`),
    gte: (column: string, value: unknown) => where((row) => comparable(valueAt(row, column)) >= comparable(value), `&gte.${column}.${value}`),
    lt: (column: string, value: unknown) => where((row) => comparable(valueAt(row, column)) < comparable(value), `&lt.${column}.${value}`),
    in: (column: string, values: unknown[]) => where((row) => values.includes(valueAt(row, column))),
    not: (column: string) => where((row) => valueAt(row, column) != null),
    lte: (column: string, value: unknown) => where((row) => comparable(valueAt(row, column)) <= comparable(value), `&lte.${column}.${value}`),
    single: () => { single = true; return query; },
    maybeSingle: () => { single = true; return query; },
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  };
  return query;
}

// React only memoizes `cache` inside a server render, so stand in for one render per test.
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: (fn: () => unknown) => () => {
    if (!db.memo.has(fn)) db.memo.set(fn, fn());
    return db.memo.get(fn);
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "America%2FNew_York" }) }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: fakeQuery,
    rpc: fakeQuery,
    auth: {
      getUser: async () => {
        db.requests.push("auth");
        return { data: { user: { id: "user-1", created_at: "2026-01-01T00:00:00Z" } } };
      },
    },
  }),
}));

const { getDashboardData } = await import("@/lib/queries/dashboard");
const { getStatsData } = await import("@/lib/queries/stats");

async function visit() {
  db.requests = [];
  db.memo.clear();
  db.reads.clear();
  return getDashboardData();
}

const push = { id: "push", name: "Push", category: "strength", muscle_focus: ["chest"] };
const bench = { name: "Bench Press", primary_muscles: ["chest"], secondary_muscles: [], muscle_tags: [], movement_pattern: "horizontal_push" };

beforeEach(() => {
  // Tuesday. The week shown is Sunday 20 to Saturday 26 December.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T15:00:00Z") });
  vi.spyOn(console, "error").mockImplementation(() => {});
  db.failing.clear();
  db.tables = {
    profiles: [{ id: "user-1", units: "imperial", display_name: "Sam" }],
    day_types: [push],
    weekly_schedule: [{ id: "monday", day_of_week: 0, active: true, day_type_id: "push", day_type: push, cardio_day_type: null }],
    activities: [
      { id: "lift", type: "workout", start_time: "2026-12-21T15:00:00Z", day_type_id: "push", distance: null },
      // 23:30 on Saturday in New York, so last week even though it is Sunday in UTC.
      { id: "late-run", type: "run", start_time: "2026-12-20T04:30:00Z", day_type_id: null, distance: 5000 },
      { id: "run", type: "run", start_time: "2026-12-20T15:00:00Z", day_type_id: null, distance: 3000 },
    ],
    session_sets: [{ id: "set", exercise_id: "bench", reps: 5, weight: 100, exercise: bench, activities: { start_time: "2026-12-21T15:00:00Z" } }],
    daily_checkins: [{ date: "2026-12-15", body_weight: 81 }, { date: "2026-12-21", body_weight: 80 }],
    ai_summaries: [{ user_id: "user-1", summary_type: "weekly", subject_id: "2026-12-20", content: "Nice week", generated_at: "now" }],
  };
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("getDashboardData", () => {
  it("derives every card from the shared rows", async () => {
    const data = await visit();

    expect(data.weeklyStats).toEqual({ runDistance: 3, sessionCount: 2, totalVolume: 500, weightDelta: -1 });
    expect(data.muscleCoverage).toMatchObject({ coverage: { chest: 1 }, totalSets: 1 });
    expect(data.calendar.activities).toHaveLength(3);
    expect(data.checklist[0].workout?.matched?.id).toBe("lift");
    expect(data.adherence).toMatchObject({ weekStart: "2026-12-20", summary: { planned: 1, completed: 1 } });
    expect(data.streak).toBe(3);
    expect(data.aiSummary?.content).toBe("Nice week");
  });

  it("reads each table once and writes nothing when the plan is already stored", async () => {
    await visit();
    await visit();

    expect(db.requests.toSorted()).toEqual([
      "auth",
      "read activities",
      "read activities", // Every run ever, which fitness depends on.
      "read ai_summaries",
      "read daily_checkins",
      "read day_types",
      "read exercise_session_stats",
      "read planned_slots",
      "read profiles",
      "read profiles", // Heart-rate zones.
      "read schedule_overrides",
      "read session_sets",
      "read weekly_schedule",
      "read workout_totals",
    ]);
  });

  it("refills only the current week after a schedule edit clears it", async () => {
    await visit();
    const stored = db.tables.planned_slots.length;
    db.tables.planned_slots = db.tables.planned_slots.filter((row) => row.week_start !== "2026-12-20");
    expect(db.tables.planned_slots).toHaveLength(stored - 1);

    const data = await visit();
    expect(db.requests.filter((request) => request === "write planned_slots")).toHaveLength(1);
    expect(db.tables.planned_slots).toHaveLength(stored);
    expect(data.adherence.summary.planned).toBe(1);
  });

  it.each(["planned_slots", "schedule_overrides"])("does not store plan history when reading %s fails", async (table) => {
    db.failing.add(table);
    await visit();
    expect(db.requests).not.toContain("write planned_slots");
  });
});

describe("deload notice", () => {
  /** An hour's run every other day for ten weeks, with `lastWeekHours` on each of the last seven days. */
  function trainFor(lastWeekHours: number) {
    db.tables.activities = Array.from({ length: 70 }, (_, daysAgo) => daysAgo).flatMap((daysAgo) => {
      const hours = daysAgo < 7 ? lastWeekHours : daysAgo % 2;
      const start_time = new Date(Date.parse("2026-12-22T14:00:00Z") - daysAgo * 86_400_000).toISOString();
      return hours ? [{ id: `run-${daysAgo}`, type: "run", source: "strava", start_time, day_type_id: null, distance: 10_000, duration: hours * 3600 }] : [];
    });
  }

  it("matches what Stats says when a deload is due", async () => {
    trainFor(2);
    const { deload } = await visit();
    expect(deload?.reasons[0]).toContain("your usual load");
    expect(deload?.targetTL).toBeLessThan(deload!.usualTL!);

    db.memo.clear();
    db.reads.clear();
    const { advice } = await getStatsData("week");
    expect(advice.deload).toMatchObject({ recommended: true, reasons: deload!.reasons });
    expect(advice.volume).toMatchObject({ suggestedWeeklyTL: deload!.targetTL, baselineWeeklyTL: deload!.usualTL });
  });

  it("stays hidden during ordinary training", async () => {
    trainFor(0.5);
    expect((await visit()).deload).toBeNull();
  });

  it("stays hidden rather than guessing when part of the history cannot be read", async () => {
    trainFor(2);
    for (const source of ["workout_totals", "exercise_session_stats"]) {
      db.failing.clear();
      db.failing.add(source);
      const data = await visit();
      expect(data.deload).toBeNull();
      expect(data.weeklyStats.sessionCount).toBeGreaterThan(0);
    }
  });
});
