/** Twice the longest rest. Past this, the workout was probably left open by mistake. */
export const WAKE_LOCK_IDLE_LIMIT_MS = 20 * 60 * 1000;

/**
 * Keeps the screen on until the returned function is called. Browsers drop the lock whenever the
 * page is hidden, so it is taken again on return. Does nothing where unsupported or refused, for
 * example in low power mode.
 */
export function keepScreenAwake(): () => void {
  if (!("wakeLock" in navigator)) return () => {};

  let lock: WakeLockSentinel | null = null;
  let requesting = false;
  let stopped = false;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  const release = () => {
    lock?.release().catch(() => {});
    lock = null;
  };

  const acquire = async () => {
    if (requesting || (lock && !lock.released)) return;
    requesting = true;
    try {
      lock = await navigator.wakeLock.request("screen");
      if (stopped) release();
    } catch {
      // Refused. The next touch asks again.
    } finally {
      requesting = false;
    }
  };

  const onActivity = () => {
    if (document.visibilityState !== "visible") return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(release, WAKE_LOCK_IDLE_LIMIT_MS);
    void acquire();
  };

  const events = ["pointerdown", "keydown", "visibilitychange"];
  events.forEach((event) => document.addEventListener(event, onActivity));
  onActivity();

  return () => {
    stopped = true;
    clearTimeout(idleTimer);
    events.forEach((event) => document.removeEventListener(event, onActivity));
    release();
  };
}
