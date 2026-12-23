"use client";

import { useEffect, useRef, useState } from "react";

const CHECK_TIMEOUT_MS = 4000;
const RECHECK_INTERVAL_MS = 15000;

// navigator.onLine only reflects whether a network interface is up, not real
// connectivity — it false-positives on VPNs, flaky WiFi, and captive portals.
// Confirm with an actual request before trusting an "offline" signal.
async function probeConnectivity(): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return false;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
    await fetch("/manifest.json", {
      method: "HEAD",
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timeout);
    return true;
  } catch {
    return false;
  }
}

export function OfflineBanner() {
  const [isOffline, setIsOffline] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const checking = useRef(false);

  useEffect(() => {
    const runCheck = async () => {
      if (checking.current) return;
      checking.current = true;
      const online = await probeConnectivity();
      checking.current = false;

      setIsOffline((prev) => {
        if (online) return false;
        if (!prev) setDismissed(false);
        return true;
      });
    };

    runCheck();
    window.addEventListener("online", runCheck);
    window.addEventListener("offline", runCheck);

    const interval = setInterval(() => {
      if (isOffline) runCheck();
    }, RECHECK_INTERVAL_MS);

    return () => {
      window.removeEventListener("online", runCheck);
      window.removeEventListener("offline", runCheck);
      clearInterval(interval);
    };
  }, [isOffline]);

  if (!isOffline || dismissed) return null;

  const close = () => setDismissed(true);

  return (
    <dialog
      open
      aria-labelledby="offline-dialog-title"
      className="fixed inset-0 z-[100] m-0 p-0 border-0 max-w-none max-h-none w-full h-full flex items-center justify-center bg-black/70"
    >
      <div
        className="absolute inset-0"
        aria-hidden="true"
        onClick={close}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
        }}
      />
      <div className="relative z-10 w-full max-w-sm mx-4 rounded-3xl bg-raised p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-warn" />
            <p id="offline-dialog-title" className="section-title">
              You&apos;re offline
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close offline notice"
            className="icon-btn"
          >
            <svg aria-hidden="true" viewBox="0 0 10 10" fill="none" className="size-3">
              <path d="M1 9L9 1M1 1l8 8" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <p className="text-sm leading-relaxed text-soft">
          Strava sync needs a connection. You can still open cached pages and log workouts. Finished workouts sync when you&apos;re back online.
        </p>
      </div>
    </dialog>
  );
}
