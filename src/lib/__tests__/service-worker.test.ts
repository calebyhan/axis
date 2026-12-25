import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORIGIN = "https://axis.test";
const source = readFileSync(fileURLToPath(new URL("../../../public/sw.js", import.meta.url)), "utf8");

class FakeCache {
  entries = new Map<string, Response>();
  key = (request: Request | string) => new URL(typeof request === "string" ? request : request.url, ORIGIN).href;
  match = async (request: Request | string) => this.entries.get(this.key(request))?.clone();
  put = async (request: Request | string, response: Response) => {
    this.entries.delete(this.key(request));
    this.entries.set(this.key(request), response);
  };
  delete = async (request: Request | string) => this.entries.delete(this.key(request));
  keys = async () => [...this.entries.keys()].map((url) => new Request(url));
  addAll = async () => {};
}

type Listener = (event: Record<string, unknown>) => void;

function startWorker(network: (request: Request) => Promise<Response>) {
  const stores = new Map<string, FakeCache>();
  const listeners = new Map<string, Listener>();
  const messages: Record<string, unknown>[] = [];
  const skipWaiting = vi.fn(async () => {});
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new FakeCache());
    return stores.get(name)!;
  };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting,
    clients: { claim: async () => {}, matchAll: async () => [{ postMessage: (message: Record<string, unknown>) => messages.push(message) }] },
  };
  runInNewContext(source, {
    self, URL, Request, Response, Headers, Date, setTimeout, clearTimeout, console,
    caches: { open, keys: async () => [...stores.keys()], delete: async (name: string) => stores.delete(name) },
    fetch: network,
  });

  const background: Promise<unknown>[] = [];
  return {
    open,
    messages,
    skipWaiting,
    settle: () => Promise.all(background),
    async request(path: string, { navigate = false, headers = {} }: { navigate?: boolean; headers?: Record<string, string> } = {}) {
      const request = new Request(ORIGIN + path, { headers });
      if (navigate) Object.defineProperty(request, "mode", { value: "navigate" });
      let response: Promise<Response> | null = null;
      listeners.get("fetch")!({
        request,
        respondWith: (value: Promise<Response>) => { response = value; },
        waitUntil: (value: Promise<unknown>) => background.push(value),
      });
      return response as Promise<Response> | null;
    },
    async fire(type: string, event: Record<string, unknown> = {}) {
      listeners.get(type)!({ ...event, waitUntil: (value: Promise<unknown>) => background.push(value) });
      await Promise.all(background);
    },
  };
}

/** `type` is read-only and only the browser sets it to "basic". */
function page(body: string, headers: Record<string, string> = {}) {
  const response = new Response(body, { headers });
  Object.defineProperty(response, "type", { value: "basic" });
  const clone = response.clone.bind(response);
  response.clone = () => Object.defineProperty(clone(), "type", { value: "basic" }) as Response;
  return response;
}

const later = <T,>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => { vi.useFakeTimers({ now: new Date("2026-12-25T12:00:00Z") }); });
afterEach(() => { vi.useRealTimers(); });

describe("pages on a weak signal", () => {
  it("uses the network when it answers in time", async () => {
    const worker = startWorker(async () => page("fresh"));
    await (await worker.open("axis-pwa-v3-pages")).put(ORIGIN + "/dashboard", page("saved"));
    expect(await (await worker.request("/dashboard", { navigate: true }))!.text()).toBe("fresh");
    expect(worker.messages).toEqual([]);
  });

  it("shows the saved page after a few seconds, then announces the newer one", async () => {
    const worker = startWorker(() => later(10_000, page("fresh")));
    const pages = await worker.open("axis-pwa-v3-pages");
    await pages.put(ORIGIN + "/dashboard", page("saved"));

    const response = worker.request("/dashboard", { navigate: true });
    await vi.advanceTimersByTimeAsync(3000);
    expect(await (await response)!.text()).toBe("saved");
    expect(worker.messages).toEqual([]);

    await vi.advanceTimersByTimeAsync(7000);
    await worker.settle();
    expect(await (await pages.match("/dashboard"))!.text()).toBe("fresh");
    expect(worker.messages).toEqual([{ type: "AXIS_PAGE_UPDATED", url: ORIGIN + "/dashboard" }]);
  });

  it("keeps waiting when there is nothing saved to show", async () => {
    const worker = startWorker(() => later(20_000, page("fresh")));
    const response = worker.request("/stats", { navigate: true });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await (await response)!.text()).toBe("fresh");
  });

  async function askStatus(worker: ReturnType<typeof startWorker>) {
    const reply = vi.fn();
    void worker.fire("message", { data: { type: "AXIS_PAGE_STATUS", url: ORIGIN + "/dashboard" }, source: { postMessage: reply } });
    return reply.mock.calls.map(([message]) => message.type);
  }

  it("tells a page that starts late whether it is a saved copy or already outdated", async () => {
    const worker = startWorker(() => later(10_000, page("fresh")));
    await (await worker.open("axis-pwa-v3-pages")).put(ORIGIN + "/dashboard", page("saved"));
    const response = worker.request("/dashboard", { navigate: true });
    await vi.advanceTimersByTimeAsync(3000);
    await response;
    expect(await askStatus(worker)).toEqual(["AXIS_PAGE_SAVED"]);

    await vi.advanceTimersByTimeAsync(7000);
    expect(await askStatus(worker)).toEqual(["AXIS_PAGE_UPDATED"]);
    expect(await askStatus(worker)).toEqual([]);
  });

  it("does not claim to be updating once the network has failed", async () => {
    for (const delay of [0, 5000]) {
      const worker = startWorker(() => new Promise((_, reject) => setTimeout(() => reject(new TypeError("offline")), delay)));
      await (await worker.open("axis-pwa-v3-pages")).put(ORIGIN + "/dashboard", page("saved"));
      const response = worker.request("/dashboard", { navigate: true });
      await vi.advanceTimersByTimeAsync(6000);
      expect(await (await response)!.text()).toBe("saved");
      expect(await askStatus(worker)).toEqual([]);
    }
  });

  it("falls back to a full page load when in-app navigation hangs and the page is saved", async () => {
    const worker = startWorker(() => later(60_000, page("fresh")));
    await (await worker.open("axis-pwa-v3-pages")).put(ORIGIN + "/stats", page("saved"));
    const response = worker.request("/stats?_rsc=abc", { headers: { rsc: "1" } });
    await vi.advanceTimersByTimeAsync(8000);
    expect((await response)!.type).toBe("error");
  });
});

describe("updating to a new version", () => {
  it("waits for the app to close, because taking over cuts off whatever is loading", async () => {
    const worker = startWorker(async () => page("fresh"));
    await worker.fire("install");
    expect(worker.skipWaiting).not.toHaveBeenCalled();
  });

  it("does not hold up the app to clean up old files", async () => {
    const worker = startWorker(async () => page("code"));
    const files = await worker.open("axis-pwa-v3-static");
    await files.put(ORIGIN + "/_next/static/chunks/a.js", page("code"));
    const rewrite = vi.spyOn(files, "put");
    await worker.fire("activate");
    expect(rewrite).not.toHaveBeenCalled();
  });
});

describe("saved files", () => {
  const chunk = "/_next/static/chunks/a.js";
  const appStarted = (worker: ReturnType<typeof startWorker>) =>
    worker.fire("message", { data: { type: "AXIS_PAGE_STATUS", url: ORIGIN + "/dashboard" }, source: { postMessage: () => {} } });

  it("still shows a page that could not be saved, such as when storage is full", async () => {
    const worker = startWorker(async () => page("fresh"));
    (await worker.open("axis-pwa-v3-pages")).put = async () => { throw new DOMException("full", "QuotaExceededError"); };
    expect(await (await worker.request("/stats", { navigate: true }))!.text()).toBe("fresh");
  });

  it("serves app files from the cache", async () => {
    const network = vi.fn(async () => page("code"));
    const worker = startWorker(network);
    await worker.request(chunk).then((response) => response);
    await worker.settle();
    expect(await (await worker.request(chunk))!.text()).toBe("code");
    expect(network).toHaveBeenCalledTimes(1);
  });

  it("drops app files from old versions once they go unused for a month", async () => {
    const worker = startWorker(async () => page("code"));
    await worker.request("/_next/static/chunks/old.js").then((response) => response);
    await worker.request(chunk).then((response) => response);
    await worker.settle();

    for (let day = 0; day < 31; day += 5) {
      vi.setSystemTime(Date.now() + 5 * DAY);
      await worker.request(chunk).then((response) => response);
      await worker.settle();
    }
    await appStarted(worker);

    const files = (await (await worker.open("axis-pwa-v3-static")).keys()).map((request) => new URL(request.url).pathname);
    expect(files).toEqual([chunk]);
  });

  it("keeps files saved before last-used dates existed", async () => {
    const worker = startWorker(async () => page("code"));
    const files = await worker.open("axis-pwa-v3-static");
    await files.put(ORIGIN + chunk, page("code"));
    await appStarted(worker);
    expect(await files.keys()).toHaveLength(1);
  });

  it("caps saved in-app navigations without dropping whole pages", async () => {
    const worker = startWorker(async () => page("rsc"));
    await worker.request("/dashboard", { navigate: true }).then((response) => response);
    for (let i = 0; i < 90; i++) await worker.request(`/log?_rsc=${i}`, { headers: { rsc: "1" } }).then((response) => response);
    await worker.settle();
    const urls = (await (await worker.open("axis-pwa-v3-pages")).keys()).map((request) => request.url);
    expect(urls.length).toBeLessThanOrEqual(61);
    expect(urls).toContain(ORIGIN + "/dashboard");
  });
});
