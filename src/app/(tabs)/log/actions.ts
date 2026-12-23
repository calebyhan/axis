"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { autoGenerateRunSummary } from "@/lib/ai/auto-generate";
import { rememberTimeZone } from "@/lib/remember-time-zone";

interface SaveManualRunPayload {
  start_time?: string;
  duration: number;
  distance: number;
  suffer_score: number;
  notes: string | null;
  timezone?: string;
}

interface SaveBodyWeightPayload {
  date: string;
  body_weight: number;
}

export async function saveManualRun(payload: SaveManualRunPayload): Promise<{ error: string | null }> {
  const { supabase, user } = await getSession();
  if (!user) return { error: "Not authenticated" };

  const startTime = new Date(payload.start_time ?? Date.now());
  if (Number.isNaN(startTime.getTime())) {
    return { error: "Invalid run start time." };
  }

  if (!Number.isFinite(payload.duration) || payload.duration <= 0) {
    return { error: "Enter a valid duration." };
  }

  if (!Number.isFinite(payload.distance) || payload.distance <= 0) {
    return { error: "Enter a valid distance." };
  }

  await rememberTimeZone(supabase, user.id, payload.timezone);

  const { data: insertedActivity, error } = await supabase
    .from("activities")
    .insert({
      user_id: user.id,
      type: "manual_run",
      source: "manual",
      start_time: startTime.toISOString(),
      duration: Math.floor(payload.duration),
      distance: payload.distance,
      suffer_score: payload.suffer_score,
      notes: payload.notes,
    })
    .select("id")
    .single();

  if (error) {
    console.error("[action] saveManualRun failed", error.message);
    return { error: "Failed to save run. Please try again." };
  }

  revalidatePath("/dashboard");
  revalidatePath("/activity");
  revalidatePath("/stats");

  if (insertedActivity) {
    const userId = user.id;
    const newActivityId = insertedActivity.id;
    after(async () => {
      await autoGenerateRunSummary(supabase, userId, newActivityId);
    });
  }

  return { error: null };
}

export async function saveBodyWeight(payload: SaveBodyWeightPayload): Promise<{ error: string | null }> {
  const { supabase, user } = await getSession();
  if (!user) return { error: "Not authenticated" };

  if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.date)) {
    return { error: "Invalid date." };
  }

  if (!Number.isFinite(payload.body_weight) || payload.body_weight <= 0) {
    return { error: "Enter a valid weight." };
  }

  const { error } = await supabase.from("daily_checkins").upsert(
    {
      user_id: user.id,
      date: payload.date,
      body_weight: payload.body_weight,
      notes: null,
    },
    { onConflict: "user_id,date" }
  );

  if (error) {
    console.error("[action] saveBodyWeight failed", error.message);
    return { error: "Failed to save weight. Please try again." };
  }

  revalidatePath("/dashboard");
  revalidatePath("/log");
  revalidatePath("/stats");
  return { error: null };
}

export async function deleteBodyWeight(date: string): Promise<{ error: string | null }> {
  const { supabase, user } = await getSession();
  if (!user) return { error: "Not authenticated" };

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { error: "Invalid date." };
  }

  const { error } = await supabase
    .from("daily_checkins")
    .delete()
    .eq("user_id", user.id)
    .eq("date", date);

  if (error) {
    console.error("[action] deleteBodyWeight failed", error.message);
    return { error: "Failed to delete weight. Please try again." };
  }

  revalidatePath("/dashboard");
  revalidatePath("/log");
  revalidatePath("/stats");
  return { error: null };
}
