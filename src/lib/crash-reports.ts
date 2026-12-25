export interface CrashReport {
  /** Chosen by the browser, so sending the same report twice stores it once. */
  id: string;
  occurred_at: string;
  name: string;
  message: string;
  stack: string | null;
  /** Links a server error to the generic message the browser receives for it. */
  digest: string | null;
  path: string;
  app_version: string;
  user_agent: string;
}

type QueueStorage = Pick<Storage, "getItem" | "setItem">;
type Send = (url: string, init: RequestInit) => Promise<Response>;

const QUEUE_KEY = "axis-crash-reports";
const MAX_QUEUED = 10;

export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "unknown";

export function describeCrash(error: unknown, { path, userAgent }: { path: string; userAgent: string }): CrashReport {
  const known = error instanceof Error ? error : null;
  const digest = typeof error === "object" && error !== null && "digest" in error ? String(error.digest) : null;
  return {
    id: crypto.randomUUID(),
    occurred_at: new Date().toISOString(),
    name: (known?.name || "Error").slice(0, 100),
    message: (known ? known.message : String(error)).slice(0, 1000),
    stack: known?.stack?.slice(0, 4000) ?? null,
    digest: digest?.slice(0, 100) ?? null,
    // Without the query, which can hold sign-in codes.
    path: path.split(/[?#]/)[0].slice(0, 200),
    app_version: APP_VERSION,
    user_agent: userAgent.slice(0, 400),
  };
}

function readQueue(storage: QueueStorage): CrashReport[] {
  try {
    const queue: unknown = JSON.parse(storage.getItem(QUEUE_KEY) ?? "[]");
    return Array.isArray(queue) ? queue : [];
  } catch {
    return [];
  }
}

function writeQueue(storage: QueueStorage, queue: CrashReport[]) {
  try {
    storage.setItem(QUEUE_KEY, JSON.stringify(queue.slice(-MAX_QUEUED)));
  } catch {
    // Storage is full or blocked. Reporting a crash must never cause another.
  }
}

/** Saved on the device first, because a crash often comes with a bad connection. */
export function queueCrash(storage: QueueStorage, report: CrashReport) {
  writeQueue(storage, [...readQueue(storage), report]);
}

let sending = false;

/** Sends saved reports. Those that do not get through stay for next time. */
export async function sendQueuedCrashes(storage: QueueStorage, send: Send): Promise<void> {
  if (sending) return;
  sending = true;
  try {
    for (const report of readQueue(storage)) {
      const response = await send("/api/crash-reports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(report),
        keepalive: true,
        // Signed out, the app answers with a redirect to the login page. That is not a success.
        redirect: "manual",
      });
      if (!response.ok && response.status !== 400) return;
      writeQueue(storage, readQueue(storage).filter(({ id }) => id !== report.id));
    }
  } catch {
    // Offline.
  } finally {
    sending = false;
  }
}

/** Saves and sends an error from the browser. Never throws, even where storage is blocked. */
export function reportCrash(error: unknown): void {
  // Development uses the live database, and its errors are already on screen.
  if (process.env.NODE_ENV !== "production") return;
  try {
    queueCrash(window.localStorage, describeCrash(error, { path: window.location.pathname, userAgent: navigator.userAgent }));
  } catch {
    return;
  }
  sendPendingCrashes();
}

export function sendPendingCrashes(): void {
  try {
    void sendQueuedCrashes(window.localStorage, (url, init) => fetch(url, init));
  } catch {
    // Storage is blocked, so nothing is saved either.
  }
}

/** Arguments for the `record_app_error` database function. */
export function crashReportArgs(report: CrashReport, source: "browser" | "server") {
  return {
    p_id: report.id,
    p_occurred_at: report.occurred_at,
    p_source: source,
    p_name: report.name,
    p_message: report.message,
    p_stack: report.stack,
    p_digest: report.digest,
    p_path: report.path,
    p_app_version: report.app_version,
    p_user_agent: report.user_agent,
  };
}
