import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepScreenAwake, WAKE_LOCK_IDLE_LIMIT_MS } from "@/lib/screen-wake-lock";

class FakeLock {
  released = false;
  release = vi.fn(async () => { this.released = true; });
}

let doc: EventTarget & { visibilityState: string };
let locks: FakeLock[];
let request: ReturnType<typeof vi.fn>;
let stop: () => void;

const settle = () => vi.advanceTimersByTimeAsync(0);
const held = () => locks.filter((lock) => !lock.released).length;

/** Browsers drop the lock by themselves whenever the page is hidden. */
async function setVisible(visible: boolean) {
  doc.visibilityState = visible ? "visible" : "hidden";
  if (!visible) locks.forEach((lock) => { lock.released = true; });
  doc.dispatchEvent(new Event("visibilitychange"));
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers();
  locks = [];
  request = vi.fn(async () => { const lock = new FakeLock(); locks.push(lock); return lock; });
  doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("navigator", { wakeLock: { request } });
  stop = () => {};
});
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("keepScreenAwake", () => {
  it("holds one lock until stopped", async () => {
    stop = keepScreenAwake();
    await settle();
    doc.dispatchEvent(new Event("pointerdown"));
    await settle();
    expect(request).toHaveBeenCalledTimes(1);
    expect(held()).toBe(1);

    stop();
    await settle();
    expect(held()).toBe(0);
    doc.dispatchEvent(new Event("pointerdown"));
    await settle();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("takes the lock back after switching apps", async () => {
    stop = keepScreenAwake();
    await settle();
    await setVisible(false);
    expect(held()).toBe(0);
    expect(request).toHaveBeenCalledTimes(1);
    await setVisible(true);
    expect(held()).toBe(1);
  });

  it("lets the screen sleep when a workout is forgotten, until the next touch", async () => {
    stop = keepScreenAwake();
    await settle();
    await vi.advanceTimersByTimeAsync(WAKE_LOCK_IDLE_LIMIT_MS - 1000);
    doc.dispatchEvent(new Event("pointerdown"));
    await vi.advanceTimersByTimeAsync(WAKE_LOCK_IDLE_LIMIT_MS - 1000);
    expect(held()).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(held()).toBe(0);
    doc.dispatchEvent(new Event("pointerdown"));
    await settle();
    expect(held()).toBe(1);
  });

  it("releases a lock that arrives after stopping", async () => {
    keepScreenAwake()();
    await settle();
    expect(held()).toBe(0);
  });

  it("does nothing where the browser refuses or lacks support", async () => {
    request.mockRejectedValue(new Error("low power mode"));
    stop = keepScreenAwake();
    await settle();
    expect(held()).toBe(0);

    vi.stubGlobal("navigator", {});
    expect(() => keepScreenAwake()()).not.toThrow();
  });
});
