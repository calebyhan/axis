import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  user: { id: "user-1" } as { id: string } | null,
  rpc: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/ai/auto-generate", () => ({ autoGenerateWorkoutSummary: vi.fn() }));
vi.mock("@/lib/remember-time-zone", () => ({ rememberTimeZone: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  getSession: async () => ({ user: state.user, supabase: { rpc: state.rpc } }),
}));

const { POST } = await import("@/app/api/workouts/route");

const valid = {
  user_id: "user-1",
  start_time: "2026-12-22T15:00:00.000Z",
  duration: 61.8,
  day_type_id: null,
  sets: [{ exercise_id: "bench", set_number: 1, reps: 5, weight: 100, rpe: 8 }],
};

async function post(body: unknown) {
  const response = await POST(new Request("http://axis.test/api/workouts", { method: "POST", body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.user = { id: "user-1" };
  state.rpc.mockReset().mockResolvedValue({ data: "activity-1", error: null });
});

describe("POST /api/workouts", () => {
  it("saves a valid workout", async () => {
    expect(await post(valid)).toEqual({ status: 200, body: { activityId: "activity-1" } });
    expect(state.rpc).toHaveBeenCalledWith("save_workout_session", {
      p_start_time: valid.start_time,
      p_duration: 61,
      p_day_type_id: null,
      p_sets: [{ ...valid.sets[0], feel: null }],
    });
  });

  it("saves how an exercise felt", async () => {
    await post({ ...valid, sets: [{ ...valid.sets[0], rpe: 9, feel: "hard", extra: 1 }] });
    expect(state.rpc.mock.calls[0][1].p_sets).toEqual([{ ...valid.sets[0], rpe: 9, feel: "hard" }]);
  });

  it("never saves one account's queued workout to another", async () => {
    state.user = { id: "user-2" };
    expect((await post(valid)).status).toBe(403);
    state.user = null;
    expect((await post(valid)).status).toBe(401);
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it.each([
    [null],
    [{ ...valid, sets: undefined }],
    [{ ...valid, sets: [] }],
    [{ ...valid, sets: [null] }],
    [{ ...valid, start_time: "soon" }],
    [{ ...valid, sets: [{ ...valid.sets[0], reps: 0 }] }],
    [{ ...valid, sets: [{ ...valid.sets[0], rpe: 11 }] }],
    [{ ...valid, sets: [{ ...valid.sets[0], feel: "brutal" }] }],
  ])("rejects invalid input %#", async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("separates data the database refuses from outages worth retrying", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "23503", message: "missing exercise" } });
    expect((await post(valid)).status).toBe(400);
    state.rpc.mockResolvedValue({ data: null, error: { code: "57P03", message: "starting up" } });
    expect((await post(valid)).status).toBe(503);
  });
});
