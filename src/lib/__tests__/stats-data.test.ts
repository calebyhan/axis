import { afterEach, beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  requests: [] as string[],
  failing: new Set<string>(),
  memo: new Map<unknown, unknown>(),
}));

/** Returns a table's rows as they are. Filters are the database's job and are covered elsewhere. */
function fakeQuery(name: string) {
  let single = false;
  const query: Record<string, unknown> = {
    single: () => { single = true; return query; },
    maybeSingle: () => { single = true; return query; },
    then: (resolve: (value: unknown) => unknown) => {
      db.requests.push(name);
      const rows = db.tables[name] ?? [];
      const result = db.failing.has(name) ? { data: null, error: { message: "boom" } } : { data: single ? rows[0] ?? null : rows, error: null };
      return Promise.resolve(result).then(resolve);
    },
  };
  for (const method of ["select", "order", "range", "eq", "in", "not", "gte", "lt", "lte", "upsert", "abortSignal"]) query[method] = () => query;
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
    rpc: (name: string) => fakeQuery(name),
    auth: { getUser: async () => ({ data: { user: { id: "user-1", created_at: "2026-01-01T00:00:00Z" } } }) },
  }),
}));

const { getStatsData } = await import("@/lib/queries/stats");

const lift = (activity_id: string, start_time: string, weight: number, sets = 3) => ({
  activity_id, start_time, exercise_id: "bench", sets, volume: sets * 5 * weight, best_weight: weight, best_reps: 5,
  best_set_number: 1, best_created_at: start_time, effort_score: weight * 1.27,
});

beforeEach(() => {
  // Friday. The week shown is Sunday 20 December through today.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T17:00:00Z") });
  vi.spyOn(console, "error").mockImplementation(() => {});
  db.requests = [];
  db.failing.clear();
  db.memo.clear();
  const workouts = [lift("w1", "2026-12-16T15:00:00Z", 100), lift("w2", "2026-12-22T15:00:00Z", 105)];
  db.tables = {
    exercises: [{ id: "bench", name: "Bench Press", primary_muscles: ["chest"], secondary_muscles: [], muscle_tags: [], movement_pattern: "horizontal_push" }],
    exercise_session_stats: workouts,
    workout_totals: workouts.map(({ activity_id, start_time, sets, volume }) => ({ activity_id, start_time, sets, volume, raw_load: volume * 8 })),
    exercise_bests_before: [{ exercise_id: "bench", best_e1rm: 110 }],
    activities: [
      { id: "w1", type: "workout", start_time: "2026-12-16T15:00:00Z", distance: null },
      { id: "w2", type: "workout", start_time: "2026-12-22T15:00:00Z", distance: null },
      { id: "r1", type: "run", source: "strava", start_time: "2026-12-23T15:00:00Z", duration: 1800, distance: 5000, avg_pace: 360, avg_heartrate: 150, max_heartrate: 195, best_efforts: [{ name: "1k", pr_rank: 1 }] },
    ],
    daily_checkins: [{ date: "2026-12-15", body_weight: 81 }, { date: "2026-12-21", body_weight: 80 }],
    profiles: [{ max_heart_rate: 185 }],
  };
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("derives every tab from the shared rows", async () => {
  const stats = await getStatsData("week");

  expect(stats.workoutSummary).toMatchObject({ sessionCount: 1, totalSets: 3, totalVolume: 1575, muscleCoverage: { chest: 3 } });
  expect(stats.volume.find((day) => day.period === "2026-12-22")).toEqual({ period: "2026-12-22", volume: 1575 });
  expect(stats.previousOverview).toMatchObject({ workoutSessions: 1, totalVolume: 1500, bodyWeight: 81 });
  expect(stats.running).toMatchObject([{ id: "r1", date: "2026-12-23", best_efforts: [{ name: "1k" }] }]);
  expect(stats.body).toEqual([{ date: "2026-12-21", body_weight: 80 }]);
  expect(stats.predictions.maxHeartRateSources).toEqual({ profile: 185, observed: 195 });
  // Shown for this week only, but fitness carries over from the week before.
  expect(stats.trainingLoad[0]).toMatchObject({ date: "2026-12-20", dailyTL: 0 });
  expect(stats.trainingLoad[0].ctl).toBeGreaterThan(0);
  // 105 kg x 5 beats both last week and the best before the rows that were loaded.
  expect(stats.personalRecords).toMatchObject([{ activityId: "w2", e1rm: 122.5 }]);
});

it("reads each table once, apart from the heavier run details", async () => {
  await getStatsData("week");
  const counts = Object.fromEntries([...new Set(db.requests)].map((name) => [name, db.requests.filter((r) => r === name).length]));
  expect(counts).toEqual({
    activities: 2, daily_checkins: 1, day_types: 1, exercise_bests_before: 1, exercise_session_stats: 1, exercises: 1,
    planned_slots: 1, profiles: 1, schedule_overrides: 1, weekly_schedule: 1, workout_totals: 1,
  });
});

it("shows no records rather than false ones when earlier bests cannot be read", async () => {
  db.failing.add("exercise_bests_before");
  expect((await getStatsData("week")).personalRecords).toEqual([]);
});
