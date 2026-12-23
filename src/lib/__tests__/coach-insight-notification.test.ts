import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  rejectEventInsert: false,
  pushWorks: true,
}));
const generateNarrative = vi.hoisted(() => vi.fn());

/** Just enough of the Supabase query builder to run the cron job against in-memory rows. */
function fakeQuery(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let action: "select" | "insert" | "update" | "delete" = "select";
  let values: Row = {};

  function run() {
    const rows = (state.tables[table] ??= []);
    if (action === "insert") {
      if (table === "notification_events") {
        if (state.rejectEventInsert) return { data: [], error: { code: "23514", message: "check constraint" } };
        const taken = rows.some((row) => row.kind === values.kind && row.dedupe_key === values.dedupe_key);
        if (taken) return { data: [], error: { code: "23505", message: "duplicate" } };
      }
      const row = { id: `${table}-${rows.length + 1}`, sent_at: null, ...values };
      rows.push(row);
      return { data: [row], error: null };
    }
    const matches = rows.filter((row) => filters.every((filter) => filter(row)));
    if (action === "update") matches.forEach((row) => Object.assign(row, values));
    if (action === "delete") state.tables[table] = rows.filter((row) => !matches.includes(row));
    return { data: matches, error: null };
  }

  const one = async () => {
    const { data, error } = run();
    return { data: data[0] ?? null, error };
  };
  const query = {
    select: () => query,
    insert: (row: Row) => { action = "insert"; values = row; return query; },
    update: (row: Row) => { action = "update"; values = row; return query; },
    delete: () => { action = "delete"; return query; },
    eq: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return query; },
    single: one,
    maybeSingle: one,
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  };
  return query;
}

vi.mock("@/lib/supabase/server", () => ({ createAdminClient: () => ({ from: fakeQuery }) }));
vi.mock("web-push", () => ({
  default: {
    setVapidDetails: vi.fn(),
    sendNotification: vi.fn(async () => { if (!state.pushWorks) throw new Error("push down"); }),
  },
}));
vi.mock("@/lib/env", () => ({
  getWebPushPrivateKey: () => "private",
  getWebPushPublicKey: () => "public",
  getWebPushSubject: () => "mailto:test@example.com",
}));
vi.mock("@/lib/queries/coach", () => ({
  getActiveGoals: async () => [{ id: "goal" }],
  getCoachTrainingHistory: async () => ({ cardio: [], workouts: [] }),
  computeGoalProgress: () => [],
}));
vi.mock("@/lib/gemini/prompts/coach-insight", () => ({ buildCoachInsightPrompt: () => "prompt" }));
vi.mock("@/lib/gemini/client", () => ({
  generateNarrative,
  GeminiKeyMissingError: class extends Error {},
}));

const { runScheduledNotifications } = await import("@/lib/notifications/scheduled");

// 2026-12-20 is a Sunday.
const ticks = ["18:30", "18:45", "19:00"].map((time) => new Date(`2026-12-20T${time}:00Z`));

async function runEvening() {
  let sent = 0;
  for (const tick of ticks) sent += (await runScheduledNotifications(tick)).sent;
  return sent;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.rejectEventInsert = false;
  state.pushWorks = true;
  state.tables = {
    notification_preferences: [{
      user_id: "user-1",
      enabled: true,
      timezone: "UTC",
      coach_insight_enabled: true,
      coach_insight_day: 0,
      coach_insight_time: "18:30:00",
    }],
    push_subscriptions: [{ id: "sub", user_id: "user-1", endpoint: "e", p256dh: "p", auth: "a" }],
    profiles: [{ id: "user-1", units: "imperial" }],
  };
  generateNarrative.mockReset().mockResolvedValue("Good week.");
});

describe("weekly coach check-in", () => {
  it("writes and sends one note per week however often the cron runs", async () => {
    expect(await runEvening()).toBe(1);
    expect(generateNarrative).toHaveBeenCalledTimes(1);
    expect(state.tables.coach_messages).toHaveLength(1);
  });

  it("retries a failed push without generating another note", async () => {
    state.pushWorks = false;
    await runScheduledNotifications(ticks[0]);
    state.pushWorks = true;
    const { sent } = await runScheduledNotifications(ticks[1]);

    expect(sent).toBe(1);
    expect(generateNarrative).toHaveBeenCalledTimes(1);
    expect(state.tables.coach_messages).toHaveLength(1);
    expect(state.tables.notification_events[0]).toMatchObject({ body: "Good week." });
  });

  it("does not generate anything when the send record cannot be saved", async () => {
    state.rejectEventInsert = true;
    expect(await runEvening()).toBe(0);
    expect(generateNarrative).not.toHaveBeenCalled();
  });

  it("tries again on the next run when generation fails", async () => {
    generateNarrative.mockRejectedValueOnce(new Error("Gemini down"));
    expect(await runEvening()).toBe(1);
    expect(generateNarrative).toHaveBeenCalledTimes(2);
    expect(state.tables.coach_messages).toHaveLength(1);
  });
});
