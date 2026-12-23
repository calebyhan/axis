"use client";

import { createContext, use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  createPendingWorkout,
  listPendingWorkouts,
  putPendingWorkout,
  removePendingWorkout,
  type PendingWorkout,
} from "@/lib/offline/pending-workouts";
import type { SaveWorkoutPayload } from "@/lib/workout-payload";
import { sendWorkout, syncPendingWorkouts } from "@/lib/workout-sync";

const RETRY_INTERVAL_MS = 30_000;

export type FinishResult = { status: "saved" | "queued" } | { status: "failed"; error: string };

interface WorkoutSyncValue {
  pending: PendingWorkout[];
  syncing: boolean;
  /** Changes each time queued workouts reach the server. */
  lastSyncedAt: number | null;
  /** Saves a finished workout, or queues it on this device when the server can't be reached. */
  finishWorkout: (label: string, payload: SaveWorkoutPayload) => Promise<FinishResult>;
  /** Tries the queue again now, including workouts the server refused before. */
  retryNow: () => Promise<void>;
  discard: (workout: PendingWorkout) => Promise<void>;
}

const WorkoutSyncContext = createContext<WorkoutSyncValue | null>(null);

export function WorkoutSyncProvider({ userId, children }: { userId: string | null; children: React.ReactNode }) {
  const { refresh } = useRouter();
  const [pending, setPending] = useState<PendingWorkout[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const running = useRef(false);

  const sync = useCallback(async (includeRejected: boolean) => {
    if (!userId || running.current) return;
    running.current = true;
    try {
      const queued = await listPendingWorkouts(userId);
      setPending(queued);
      const sendable = queued.filter((workout) => includeRejected || !workout.error);
      if (sendable.length === 0) return;

      setSyncing(true);
      const savedCount = await syncPendingWorkouts(sendable, {
        send: (workout) => sendWorkout(userId, workout.payload),
        remove: (workout) => removePendingWorkout(workout.key),
        markRejected: (workout, error) => putPendingWorkout({ ...workout, error }),
      });
      setPending(await listPendingWorkouts(userId));
      if (savedCount > 0) {
        setLastSyncedAt(Date.now());
        refresh();
      }
    } catch (err) {
      console.error("[workout-sync] queue unavailable", String(err));
    } finally {
      running.current = false;
      setSyncing(false);
    }
  }, [refresh, userId]);

  // iOS has no background sync, so the queue is sent whenever the app is open and might be online.
  useEffect(() => {
    const trySync = () => {
      if (document.visibilityState === "visible") void sync(false);
    };
    const initial = setTimeout(trySync, 0);
    window.addEventListener("online", trySync);
    document.addEventListener("visibilitychange", trySync);
    return () => {
      clearTimeout(initial);
      window.removeEventListener("online", trySync);
      document.removeEventListener("visibilitychange", trySync);
    };
  }, [sync]);

  // A weak signal never fires "online", so keep trying while something is waiting.
  const hasSendable = pending.some((workout) => !workout.error);
  useEffect(() => {
    if (!hasSendable) return;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void sync(false);
    }, RETRY_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [hasSendable, sync]);

  const finishWorkout = useCallback(async (label: string, payload: SaveWorkoutPayload): Promise<FinishResult> => {
    if (!userId) return { status: "failed", error: "You're signed out. Your draft is kept on this device; sign in to save it." };

    const result = await sendWorkout(userId, payload);
    if (result.status === "saved") return { status: "saved" };
    if (result.status === "rejected") return { status: "failed", error: result.error };

    const workout = createPendingWorkout(userId, label, payload);
    try {
      await putPendingWorkout(workout);
    } catch (err) {
      console.error("[workout-sync] could not queue workout", String(err));
      return { status: "failed", error: "Couldn't reach Axis or store the workout. Keep the app open and finish again when you have signal." };
    }
    setPending((prev) => [...prev.filter((item) => item.key !== workout.key), workout]);
    return { status: "queued" };
  }, [userId]);

  const retryNow = useCallback(() => sync(true), [sync]);

  const discard = useCallback(async (workout: PendingWorkout) => {
    await removePendingWorkout(workout.key);
    setPending((prev) => prev.filter((item) => item.key !== workout.key));
  }, []);

  return (
    <WorkoutSyncContext.Provider value={{ pending, syncing, lastSyncedAt, finishWorkout, retryNow, discard }}>
      {children}
    </WorkoutSyncContext.Provider>
  );
}

export function useWorkoutSync() {
  const ctx = use(WorkoutSyncContext);
  if (!ctx) throw new Error("useWorkoutSync must be used within WorkoutSyncProvider");
  return ctx;
}
