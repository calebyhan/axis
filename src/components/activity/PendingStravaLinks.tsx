"use client";

import { useState } from "react";
import { formatZonedDate } from "@/lib/time-zone";

interface Candidate {
  id: string;
  start_time: string;
  duration: number | null;
  name: string | null;
}

interface PendingLink {
  id: string;
  strava_data: {
    name: string | null;
    start_time: string;
    duration: number | null;
    avg_heartrate: number | null;
    max_heartrate: number | null;
    calories: number | null;
    suffer_score: number | null;
  };
  candidates: Candidate[];
}

interface Props {
  links: PendingLink[];
  timeZone: string;
}

function formatDuration(secs: number | null): string {
  if (!secs) return "—";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatTime(iso: string, timeZone: string): string {
  return formatZonedDate(iso, timeZone, {
    weekday: "short", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit",
  });
}

export function PendingStravaLinks({ links: initialLinks, timeZone }: Props) {
  const [links, setLinks] = useState(initialLinks);
  const [resolving, setResolving] = useState<string | null>(null);
  const [errorById, setErrorById] = useState<Record<string, string>>({});

  if (links.length === 0) return null;

  async function resolve(pendingLinkId: string, activityId: string) {
    setResolving(pendingLinkId);
    setErrorById((prev) => ({ ...prev, [pendingLinkId]: "" }));
    try {
      const res = await fetch("/api/strava/link-workout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pendingLinkId, activityId }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null) as { error?: string } | null;
        throw new Error(body?.error ?? "Link failed");
      }
      setLinks((prev) => prev.filter((l) => l.id !== pendingLinkId));
      setErrorById((prev) => {
        const next = { ...prev };
        delete next[pendingLinkId];
        return next;
      });
    } catch {
      setErrorById((prev) => ({ ...prev, [pendingLinkId]: "Could not link this workout. Please try again." }));
    } finally {
      setResolving(null);
    }
  }

  async function dismiss(pendingLinkId: string) {
    setResolving(pendingLinkId);
    setErrorById((prev) => ({ ...prev, [pendingLinkId]: "" }));
    try {
      const res = await fetch("/api/strava/link-workout/dismiss", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pendingLinkId }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null) as { error?: string } | null;
        throw new Error(body?.error ?? "Dismiss failed");
      }
      setLinks((prev) => prev.filter((l) => l.id !== pendingLinkId));
      setErrorById((prev) => {
        const next = { ...prev };
        delete next[pendingLinkId];
        return next;
      });
    } catch {
      setErrorById((prev) => ({ ...prev, [pendingLinkId]: "Could not dismiss this link. Please try again." }));
    } finally {
      setResolving(null);
    }
  }

  return (
    <div className="mb-5 flex flex-col gap-3">
      {links.map((link) => (
        <div key={link.id} className="card flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="section-title">Match this watch workout</h2>
              <div className="mt-0.5 text-sm text-muted">{link.strava_data.name ?? "Workout"}, {formatTime(link.strava_data.start_time, timeZone)}</div>
            </div>
            <div className="text-right shrink-0 text-sm text-muted">
              {formatDuration(link.strava_data.duration)}
              {link.strava_data.avg_heartrate != null && (
                <div className="text-xs text-faint">{Math.round(link.strava_data.avg_heartrate)} bpm avg</div>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="text-[0.8125rem] text-muted">Which logged session is it?</div>
            {link.candidates.map((c) => (
              <button
                key={c.id}
                type="button"
                disabled={resolving === link.id}
                onClick={() => resolve(link.id, c.id)}
                className="flex w-full flex-col gap-1 rounded-xl bg-fill px-3 py-2.5 text-[0.9375rem] transition-colors hover:bg-fill-strong disabled:opacity-40 text-left sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="min-w-0 truncate">{c.name ?? "Workout"}</span>
                <span className="text-muted text-xs">{formatTime(c.start_time, timeZone)}, {formatDuration(c.duration)}</span>
              </button>
            ))}
          </div>

          {errorById[link.id] && (
            <p className="text-xs text-bad">{errorById[link.id]}</p>
          )}

          <button
            type="button"
            disabled={resolving === link.id}
            onClick={() => dismiss(link.id)}
            className="btn btn-sm self-start"
          >
            None of these
          </button>
        </div>
      ))}
    </div>
  );
}
