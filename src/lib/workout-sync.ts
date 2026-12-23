import type { PendingWorkout } from "@/lib/offline/pending-workouts";
import type { SaveWorkoutPayload } from "@/lib/workout-payload";

/** Long enough for a weak signal, short enough not to leave someone waiting to leave the gym. */
const SEND_TIMEOUT_MS = 12_000;

export type SendResult =
  | { status: "saved" }
  | { status: "rejected"; error: string }
  | { status: "retry" };

/**
 * Sends one finished workout. Resending is safe even when an earlier attempt did arrive, because the
 * server recognises a session by its start time. Anything short of a clear refusal is worth retrying.
 */
export async function sendWorkout(userId: string, payload: SaveWorkoutPayload): Promise<SendResult> {
  if (!navigator.onLine) return { status: "retry" };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const response = await fetch("/api/workouts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, user_id: userId }),
      // An expired session redirects to the login page, which must not count as an answer.
      redirect: "manual",
      signal: controller.signal,
    });
    if (response.ok) {
      const body = await response.json() as { activityId?: string };
      return body.activityId ? { status: "saved" } : { status: "retry" };
    }
    if (response.status === 400) {
      const body = await response.json() as { error?: string };
      return { status: "rejected", error: body.error ?? "The server could not accept this workout." };
    }
    return { status: "retry" };
  } catch (err) {
    console.error("[workout-sync] send failed", String(err));
    return { status: "retry" };
  } finally {
    clearTimeout(timeout);
  }
}

/** Sends queued workouts oldest first and returns how many were saved. */
export async function syncPendingWorkouts(queue: PendingWorkout[], actions: {
  send: (workout: PendingWorkout) => Promise<SendResult>;
  remove: (workout: PendingWorkout) => Promise<void>;
  markRejected: (workout: PendingWorkout, error: string) => Promise<void>;
}): Promise<number> {
  let savedCount = 0;
  for (const workout of queue) {
    const result = await actions.send(workout);
    // The rest would fail the same way, each after its own timeout.
    if (result.status === "retry") break;
    if (result.status === "rejected") {
      await actions.markRejected(workout, result.error);
    } else {
      await actions.remove(workout);
      savedCount += 1;
    }
  }
  return savedCount;
}
