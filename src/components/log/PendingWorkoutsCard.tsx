"use client";

import { useWorkoutSync } from "@/context/WorkoutSyncContext";
import { formatRelativeCalendarDate } from "@/lib/dates";

/** Finished workouts still waiting on this device. Renders nothing when everything is synced. */
export function PendingWorkoutsCard() {
  const { pending, syncing, retryNow, discard } = useWorkoutSync();
  if (pending.length === 0) return null;

  return (
    <section className="card p-5" aria-labelledby="pending-workouts-title">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 id="pending-workouts-title" className="section-title">Waiting to sync</h2>
          <p className="mt-0.5 text-[0.8125rem] text-muted">Saved on this device. Syncs by itself when you have signal.</p>
        </div>
        <button type="button" onClick={() => void retryNow()} disabled={syncing} className="btn btn-sm shrink-0">
          {syncing ? "Syncing…" : "Sync now"}
        </button>
      </div>
      <ul className="mt-3 divide-y divide-line">
        {pending.map((workout) => {
          const setCount = workout.payload.sets.length;
          return (
            <li key={workout.key} className="py-2.5 last:pb-0">
              <div className="flex items-baseline justify-between gap-4">
                <span className="min-w-0 truncate text-[0.9375rem] font-medium">{workout.label}</span>
                <span className="shrink-0 text-[0.8125rem] text-muted">
                  {formatRelativeCalendarDate(workout.payload.start_time, new Date(), { weekday: "long" })}, {setCount} set{setCount === 1 ? "" : "s"}
                </span>
              </div>
              {workout.error && (
                <div className="mt-1 flex items-center justify-between gap-4">
                  <p className="text-[0.8125rem] text-bad">{workout.error}</p>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm("Delete this workout? It was never saved to Axis, so this can't be undone.")) void discard(workout);
                    }}
                    className="btn btn-danger btn-sm shrink-0"
                  >
                    Delete
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
