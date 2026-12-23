export const DEFAULT_REST_SECONDS = 120;
export const REST_STEP_SECONDS = 15;
/** How long "Rest over" stays up before it is treated as forgotten. */
export const REST_OVERTIME_LIMIT_SECONDS = 300;

const MIN_REST_SECONDS = 15;
const MAX_REST_SECONDS = 600;
const STORAGE_KEY = "axis-rest-seconds";

export interface RestStatus {
  remainingSeconds: number;
  done: boolean;
}

export function clampRestTarget(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_REST_SECONDS;
  return Math.min(MAX_REST_SECONDS, Math.max(MIN_REST_SECONDS, Math.round(seconds)));
}

/** Derived from wall-clock time, so it stays right while the phone is locked or the app is closed. */
export function getRestStatus(startedAt: number | null | undefined, targetSeconds: number, now: number): RestStatus | null {
  if (startedAt == null || !Number.isFinite(startedAt)) return null;
  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
  if (elapsed > targetSeconds + REST_OVERTIME_LIMIT_SECONDS) return null;
  return { remainingSeconds: Math.max(0, targetSeconds - elapsed), done: elapsed >= targetSeconds };
}

export function readRestTarget(): number {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === null ? DEFAULT_REST_SECONDS : clampRestTarget(Number(stored));
  } catch {
    return DEFAULT_REST_SECONDS;
  }
}

export function storeRestTarget(seconds: number): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(seconds));
  } catch {
    // Storage can be blocked or full. The new length still applies to this workout.
  }
}
