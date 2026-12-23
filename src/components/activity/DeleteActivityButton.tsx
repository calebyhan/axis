"use client";

import { useState } from "react";
import { deleteActivity } from "@/app/(tabs)/activity/actions";

export function DeleteActivityButton({ activityId }: { activityId: string }) {
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function handleDelete() {
    setPending(true);
    setError("");
    const result = await deleteActivity(activityId);
    if (result?.error) {
      setError("Could not delete activity. Please try again.");
      setPending(false);
    }
  }

  if (confirming) {
    return (
    <div className="flex flex-col items-end gap-1 shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className="rounded-full px-3 py-1.5 text-xs text-muted hover:text-white transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={pending}
            className="btn btn-danger btn-sm"
          >
            {pending ? "Deleting…" : "Delete"}
          </button>
        </div>
        {error && <p className="text-xs text-bad">{error}</p>}
      </div>
    );
  }

  return (
    <button
      type="button"
      aria-label="Delete activity"
      onClick={() => setConfirming(true)}
      className="icon-btn hover:!text-bad shrink-0"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="size-4">
        <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
      </svg>
    </button>
  );
}
