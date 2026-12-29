"use server";

import { getSession } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { manualRunError, manualRunRow, type ManualRun } from "@/lib/manual-run";
import { workoutSetRows, workoutSetsError, type WorkoutSetPayload } from "@/lib/workout-payload";

export async function deleteActivity(activityId: string): Promise<{ error: string | null }> {
  const { supabase, user } = await getSession();
  if (!user) return { error: "Not authenticated" };

  // session_sets cascade deletes via FK, so deleting the activity is sufficient
  const { error } = await supabase
    .from("activities")
    .delete()
    .eq("id", activityId);

  if (error) return { error: error.message };

  redirect("/activity");
}

export async function updateWorkoutSession(
  activityId: string,
  setsPayload: WorkoutSetPayload[]
): Promise<{ error: string | null }> {
  const { supabase, user } = await getSession();
  if (!user) return { error: "Not authenticated" };

  if (!activityId) {
    return { error: "Invalid workout." };
  }

  if (setsPayload.length === 0) {
    return { error: "A workout needs at least one set." };
  }

  const invalid = workoutSetsError(setsPayload);
  if (invalid) return { error: invalid };

  const { error } = await supabase.rpc("update_workout_session", {
    p_activity_id: activityId,
    p_sets: workoutSetRows(setsPayload),
  });

  if (error) {
    console.error("[action] updateWorkoutSession failed", error.message);
    return { error: "Failed to update workout. Please try again." };
  }

  revalidatePath("/dashboard");
  revalidatePath("/activity");
  revalidatePath(`/activity/${activityId}`);
  revalidatePath("/stats");
  return { error: null };
}

export async function updateManualRun(activityId: string, run: ManualRun): Promise<{ error: string | null }> {
  const { supabase, user } = await getSession();
  if (!user) return { error: "Not authenticated" };

  const invalid = manualRunError(run);
  if (invalid) return { error: invalid };

  // Strava runs are left alone: the next sync would undo the change.
  const { data, error } = await supabase
    .from("activities")
    .update(manualRunRow(run))
    .eq("id", activityId)
    .eq("user_id", user.id)
    .eq("type", "manual_run")
    .select("id");

  if (error) {
    console.error("[action] updateManualRun failed", error.message);
    return { error: "Failed to update run. Please try again." };
  }
  if (data.length === 0) return { error: "This run no longer exists." };

  revalidatePath("/dashboard");
  revalidatePath("/activity");
  revalidatePath(`/activity/${activityId}`);
  revalidatePath("/stats");
  return { error: null };
}
