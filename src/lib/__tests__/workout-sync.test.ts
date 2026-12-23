import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PendingWorkout } from "@/lib/offline/pending-workouts";
import { sendWorkout, syncPendingWorkouts, type SendResult } from "@/lib/workout-sync";

function workout(key: string, overrides: Partial<PendingWorkout> = {}): PendingWorkout {
  return {
    key,
    userId: "user-1",
    label: "Push",
    error: null,
    payload: { start_time: "2026-12-22T15:00:00.000Z", duration: 60, day_type_id: null, sets: [] },
    ...overrides,
  };
}

function respond(status: number, body: unknown) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
}

beforeEach(() => {
  vi.stubGlobal("navigator", { onLine: true });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("sendWorkout", () => {
  const send = () => sendWorkout("user-1", workout("a").payload);

  it("reports a stored workout as saved", async () => {
    respond(200, { activityId: "activity" });
    expect(await send()).toEqual({ status: "saved" });
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("/api/workouts");
    expect(JSON.parse(String(init?.body))).toMatchObject({ user_id: "user-1", duration: 60 });
  });

  it("rejects only what the server says is invalid", async () => {
    respond(400, { error: "Invalid set number." });
    expect(await send()).toEqual({ status: "rejected", error: "Invalid set number." });
  });

  it.each([401, 403, 500, 503])("retries later on a %s", async (status) => {
    respond(status, { error: "nope" });
    expect(await send()).toEqual({ status: "retry" });
  });

  it("retries when a login redirect or proxy page answers instead of the API", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200 })));
    expect(await send()).toEqual({ status: "retry" });
  });

  it("retries when the connection drops", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    expect(await send()).toEqual({ status: "retry" });
  });

  it("does not wait for a request when the device is offline", async () => {
    respond(200, { activityId: "activity" });
    vi.stubGlobal("navigator", { onLine: false });
    expect(await send()).toEqual({ status: "retry" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("gives up on a connection that hangs", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))))
    ));
    const result = send();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await result).toEqual({ status: "retry" });
  });
});

describe("syncPendingWorkouts", () => {
  async function sync(queue: PendingWorkout[], results: Record<string, SendResult>) {
    const removed: string[] = [];
    const failed: Record<string, string> = {};
    const sent: string[] = [];
    const savedCount = await syncPendingWorkouts(queue, {
      send: async (item) => { sent.push(item.key); return results[item.key]; },
      remove: async (item) => { removed.push(item.key); },
      markRejected: async (item, error) => { failed[item.key] = error; },
    });
    return { savedCount, removed, failed, sent };
  }

  it("removes a workout only once it is saved", async () => {
    expect(await sync([workout("a"), workout("b")], { a: { status: "saved" }, b: { status: "saved" } }))
      .toEqual({ savedCount: 2, removed: ["a", "b"], failed: {}, sent: ["a", "b"] });
  });

  it("stops at the first connection failure and keeps the rest", async () => {
    expect(await sync([workout("a"), workout("b")], { a: { status: "retry" } }))
      .toEqual({ savedCount: 0, removed: [], failed: {}, sent: ["a"] });
  });

  it("keeps a rejected workout with its reason and carries on", async () => {
    expect(await sync([workout("a"), workout("b")], { a: { status: "rejected", error: "Bad" }, b: { status: "saved" } }))
      .toEqual({ savedCount: 1, removed: ["b"], failed: { a: "Bad" }, sent: ["a", "b"] });
  });
});
