import type { SupabaseClient } from "@supabase/supabase-js";
import { runSummaryCore, workoutSummaryCore } from "@/lib/ai/generation";

// Fire-and-forget triggers for background contexts (Strava webhook ingestion, finished-workout
// saves) that have no cookie-based session. Callers pass whichever client they already have
// (admin client for the webhook, the request's session client for Server Actions) plus the
// known user id, and run this inside `after()` so it never delays the caller's response.
// Never throws — a failed auto-generation should never break activity ingestion.

export async function autoGenerateRunSummary(db: SupabaseClient, userId: string, activityId: string): Promise<void> {
  try {
    const result = await runSummaryCore(db, userId, activityId, false);
    if (result.error) console.error("[ai] autoGenerateRunSummary failed", { activityId, error: result.error });
  } catch (err) {
    console.error("[ai] autoGenerateRunSummary threw", { activityId, error: String(err) });
  }
}

export async function autoGenerateWorkoutSummary(db: SupabaseClient, userId: string, activityId: string): Promise<void> {
  try {
    const result = await workoutSummaryCore(db, userId, activityId, false);
    if (result.error) console.error("[ai] autoGenerateWorkoutSummary failed", { activityId, error: result.error });
  } catch (err) {
    console.error("[ai] autoGenerateWorkoutSummary threw", { activityId, error: String(err) });
  }
}
