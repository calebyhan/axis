"use client";

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { RoutePreview } from "./RoutePreview";

const LeafletMap = dynamic(
  () => import("./LeafletMap").then((m) => m.LeafletMap),
  { ssr: false, loading: () => <div className="w-full h-full bg-background" /> }
);

export function RouteMapExpandable({ polyline }: { polyline: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  return (
    <>
      <div className="relative w-full h-full group">
        <RoutePreview polyline={polyline} />
        <span className="btn btn-sm pointer-events-none absolute bottom-3 right-3" aria-hidden="true">Open map</span>
        <button
          type="button"
          className="absolute inset-0 z-[700] appearance-none border-0 rounded-none bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-white/35 focus-visible:ring-inset"
          onClick={() => setOpen(true)}
          aria-label="Open interactive route map"
        />
      </div>

      {open && typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[2000] bg-black/80 flex items-center justify-center p-4"
            onClick={() => setOpen(false)}
            onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Interactive route map"
          >
            <div
              className="relative w-full max-w-3xl rounded-2xl overflow-hidden bg-surface"
              style={{ height: "70vh" }}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => { if (e.key !== "Escape") e.stopPropagation(); }}
              role="document"
            >
              <LeafletMap key={`modal-${polyline}`} polyline={polyline} />
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="icon-btn !bg-raised absolute top-3 right-3 z-[1000]"
                aria-label="Close map"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
