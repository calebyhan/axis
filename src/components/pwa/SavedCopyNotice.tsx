"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

/** Stops a slow connection from refreshing the same page over and over. */
const REFRESH_COOLDOWN_MS = 30_000;

/**
 * Shown while a page is a saved copy because the network is slow (see `networkFirstPage` in sw.js).
 * When the newer version arrives, the page refreshes in place.
 */
export function SavedCopyNotice() {
  const { refresh } = useRouter();
  const pathname = usePathname();
  const [savedUrl, setSavedUrl] = useState<string | null>(null);
  const lastRefresh = useRef(0);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const currentUrl = () => window.location.href.split("#")[0];

    const onMessage = (event: MessageEvent<{ type?: string; url?: string }>) => {
      const { type, url } = event.data ?? {};
      if (url !== currentUrl()) return;
      if (type === "AXIS_PAGE_SAVED") setSavedUrl(url);
      if (type === "AXIS_PAGE_UPDATED") {
        setSavedUrl(null);
        if (Date.now() - lastRefresh.current < REFRESH_COOLDOWN_MS) return;
        lastRefresh.current = Date.now();
        refresh();
      }
    };

    navigator.serviceWorker.addEventListener("message", onMessage);
    navigator.serviceWorker.controller?.postMessage({ type: "AXIS_PAGE_STATUS", url: currentUrl() });
    return () => {
      navigator.serviceWorker.removeEventListener("message", onMessage);
      setSavedUrl(null);
    };
  }, [pathname, refresh]);

  if (!savedUrl) return null;

  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 z-40 flex justify-center px-4"
      style={{ bottom: "calc(var(--nav-h) + 0.75rem)" }}
    >
      <span className="rounded-full bg-raised px-4 py-2 text-[0.8125rem] text-soft shadow-lg">
        Slow connection. Showing saved data…
      </span>
    </div>
  );
}
