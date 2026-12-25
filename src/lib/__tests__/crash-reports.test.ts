import { beforeEach, describe, expect, it, vi } from "vitest";
import { describeCrash, queueCrash, sendQueuedCrashes } from "@/lib/crash-reports";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

const report = (message: string) => describeCrash(new Error(message), { path: "/stats", userAgent: "Safari" });
const answer = (status: number) => new Response(null, { status });
const accept = () => vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => answer(204));

let storage: ReturnType<typeof memoryStorage>;
beforeEach(() => { storage = memoryStorage(); });

describe("describeCrash", () => {
  it("keeps what is needed to find the cause", () => {
    const error = Object.assign(new Error("Loading chunk 1 failed."), { name: "ChunkLoadError", digest: "42" });
    expect(describeCrash(error, { path: "/stats?range=all#x", userAgent: "Safari" })).toMatchObject({
      name: "ChunkLoadError", message: "Loading chunk 1 failed.", digest: "42", path: "/stats", user_agent: "Safari",
      stack: expect.stringContaining("crash-reports.test"),
    });
  });

  it("copes with anything that can be thrown", () => {
    for (const thrown of [undefined, null, "text", { a: 1 }]) {
      expect(describeCrash(thrown, { path: "/", userAgent: "" })).toMatchObject({ name: "Error", message: expect.any(String), stack: null, digest: null });
    }
  });

  it("limits the size of a report", () => {
    const huge = Object.assign(new Error("m".repeat(50_000)), { stack: "s".repeat(50_000) });
    expect(JSON.stringify(describeCrash(huge, { path: "/", userAgent: "u".repeat(5000) })).length).toBeLessThan(7000);
  });
});

describe("the queue", () => {
  it("sends everything saved, oldest first, then forgets it", async () => {
    queueCrash(storage, report("one"));
    queueCrash(storage, report("two"));
    const send = accept();
    await sendQueuedCrashes(storage, send);
    expect(send.mock.calls.map(([, init]) => JSON.parse(init.body as string).message)).toEqual(["one", "two"]);
    send.mockClear();
    await sendQueuedCrashes(storage, send);
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps reports until they get through, such as when offline or signed out", async () => {
    queueCrash(storage, report("one"));
    await sendQueuedCrashes(storage, async () => { throw new TypeError("offline"); });
    await sendQueuedCrashes(storage, async () => answer(401));
    await sendQueuedCrashes(storage, async () => answer(503));
    const send = accept();
    await sendQueuedCrashes(storage, send);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("drops a report the server will never accept, so it cannot block the rest", async () => {
    queueCrash(storage, report("bad"));
    queueCrash(storage, report("good"));
    const send = vi.fn(async (url: string, init: RequestInit) => answer(url && String(init.body).includes("bad") ? 400 : 204));
    await sendQueuedCrashes(storage, send);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("does not lose a crash that happens while sending", async () => {
    queueCrash(storage, report("one"));
    await sendQueuedCrashes(storage, async () => { queueCrash(storage, report("during")); return answer(503); });
    const send = accept();
    await sendQueuedCrashes(storage, send);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("keeps only the newest ten", async () => {
    for (let i = 0; i < 15; i++) queueCrash(storage, report(`crash ${i}`));
    const send = accept();
    await sendQueuedCrashes(storage, send);
    expect(send).toHaveBeenCalledTimes(10);
    expect(JSON.parse(send.mock.calls[0][1].body as string).message).toBe("crash 5");
  });

  it("never throws when storage is blocked or damaged", async () => {
    const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(() => queueCrash(blocked, report("x"))).not.toThrow();
    await expect(sendQueuedCrashes(blocked, async () => answer(204))).resolves.toBeUndefined();
    storage.setItem("axis-crash-reports", "{not json");
    queueCrash(storage, report("x"));
    const send = accept();
    await sendQueuedCrashes(storage, send);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
