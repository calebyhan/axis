import { createHmac } from "crypto";
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const SECRET = "test-secret";
const USER_ID = "user-1";
const ATHLETE_ID = 42;
const STRAVA_ID = 9001;

const state = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  background: null as Promise<unknown> | null,
}));

/** Just enough of the Supabase query builder to run the handler against in-memory rows. */
function fakeQuery(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let action: "select" | "delete" | "update" = "select";
  let patch: Row = {};

  function run() {
    const rows = state.tables[table] ?? [];
    const matches = rows.filter((row) => filters.every((filter) => filter(row)));
    if (action === "delete") state.tables[table] = rows.filter((row) => !matches.includes(row));
    if (action === "update") matches.forEach((row) => Object.assign(row, patch));
    return { data: matches, error: null };
  }

  const query = {
    select: () => query,
    delete: () => { action = "delete"; return query; },
    update: (values: Row) => { action = "update"; patch = values; return query; },
    eq: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return query; },
    neq: (column: string, value: unknown) => { filters.push((row) => row[column] !== value); return query; },
    single: async () => ({ data: run().data[0] ?? null, error: null }),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  };
  return query;
}

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (callback: () => Promise<unknown>) => { state.background = callback(); },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [] }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ from: fakeQuery }) }));
vi.mock("@/lib/notifications/send", () => ({ sendNotificationToUser: vi.fn() }));
vi.mock("@/lib/ai/auto-generate", () => ({ autoGenerateRunSummary: vi.fn() }));
vi.mock("@/lib/strava/token", () => ({ refreshStravaToken: vi.fn() }));
vi.mock("@/lib/env", () => ({
  getStravaWebhookSigningSecret: () => SECRET,
  getStravaWebhookVerifyToken: () => "verify",
  getSupabaseSecretKey: () => "key",
  getSupabaseUrl: () => "http://supabase.test",
}));

async function sendEvent(aspectType: "create" | "update" | "delete") {
  const { POST } = await import("@/app/api/strava/webhook/route");
  const body = JSON.stringify({
    object_type: "activity",
    aspect_type: aspectType,
    object_id: STRAVA_ID,
    owner_id: ATHLETE_ID,
  });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", SECRET).update(`${timestamp}.${body}`).digest("hex");
  const request = new Request("http://axis.test/api/strava/webhook", {
    method: "POST",
    headers: { "x-strava-signature": `t=${timestamp},v1=${signature}` },
    body,
  });

  const response = await POST(request as NextRequest);
  await state.background;
  expect(response.status).toBe(200);
}

function seed(type: "run" | "workout") {
  state.tables = {
    profiles: [{
      id: USER_ID,
      strava_athlete_id: ATHLETE_ID,
      strava_access_token: "token",
      token_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    }],
    activities: [{
      id: "activity-1",
      user_id: USER_ID,
      type,
      strava_activity_id: STRAVA_ID,
      duration: 3600,
      avg_heartrate: 118,
      max_heartrate: 151,
      calories: 400,
      suffer_score: 30,
    }],
    pending_strava_links: [{ id: "link-1", user_id: USER_ID, strava_activity_id: STRAVA_ID }],
  };
}

describe("Strava webhook and stored activities", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ["workout", 401], ["workout", 403], ["workout", 404], ["workout", 500],
    ["run", 403], ["run", 404],
  ] as const)("keeps a stored %s when Strava answers %i", async (type, status) => {
    seed(type);
    const before = structuredClone(state.tables.activities);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status })));

    await sendEvent("update");

    expect(state.tables.activities).toEqual(before);
  });

  it("keeps a logged workout but drops its Strava data when the Strava activity is deleted", async () => {
    seed("workout");

    await sendEvent("delete");

    expect(state.tables.activities).toEqual([{
      id: "activity-1",
      user_id: USER_ID,
      type: "workout",
      strava_activity_id: null,
      duration: 3600,
      avg_heartrate: null,
      max_heartrate: null,
      calories: null,
      suffer_score: null,
    }]);
    expect(state.tables.pending_strava_links).toEqual([]);
  });

  it("still removes a run when the Strava activity is deleted", async () => {
    seed("run");

    await sendEvent("delete");

    expect(state.tables.activities).toEqual([]);
    expect(state.tables.pending_strava_links).toEqual([]);
  });
});
