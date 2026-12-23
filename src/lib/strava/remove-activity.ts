import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Applies a Strava `delete` event. Runs and rides came from Strava, so they go. A workout was
 * logged in Axis and only linked to a watch recording, so it stays and loses the Strava data.
 */
export async function removeStravaActivity(supabase: SupabaseClient, userId: string, stravaId: number) {
  const results = await Promise.all([
    supabase
      .from("activities")
      .delete()
      .eq("user_id", userId)
      .eq("strava_activity_id", stravaId)
      .neq("type", "workout"),
    supabase
      .from("activities")
      .update({
        strava_activity_id: null,
        avg_heartrate: null,
        max_heartrate: null,
        calories: null,
        suffer_score: null,
      })
      .eq("user_id", userId)
      .eq("strava_activity_id", stravaId)
      .eq("type", "workout"),
    supabase
      .from("pending_strava_links")
      .delete()
      .eq("user_id", userId)
      .eq("strava_activity_id", stravaId),
  ]);

  for (const { error } of results) {
    if (error) console.error("[strava] Could not apply activity deletion", { stravaId, error: error.message });
  }
}
