"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSession } from "@/lib/supabase/server";
import { generateNarrative, GeminiAPIError, GeminiKeyMissingError } from "@/lib/gemini/client";
import { getWeeklySummaryContext } from "@/lib/queries/stats";
import { getActivityWithSets, getRunTrailingWindow, getWorkoutTrailingWindow } from "@/lib/queries/activity";
import { classifyEffort } from "@/lib/effort-classification";
import { isRunEligibleForSummary, isWorkoutEligibleForSummary } from "@/lib/ai/summary-eligibility";
import { resolveActiveHRZones } from "@/lib/hr-zones";
import { normalizePaceZones } from "@/lib/pace-zones";
import { buildWeeklyPrompt } from "@/lib/gemini/prompts/weekly";
import { buildRunPrompt } from "@/lib/gemini/prompts/run";
import { buildWorkoutPrompt } from "@/lib/gemini/prompts/workout";

const MODEL = "gemini-3.1-flash-lite";

export type SummaryType = "run" | "workout" | "weekly";

export interface SummaryActionResult {
  content: string | null;
  error: string | null;
  skipped: boolean;
}

async function getCachedSummary(
  supabase: SupabaseClient,
  userId: string,
  summaryType: SummaryType,
  subjectId: string
): Promise<{ content: string; generatedAt: string } | null> {
  const { data, error } = await supabase
    .from("ai_summaries")
    .select("content, generated_at")
    .eq("user_id", userId)
    .eq("summary_type", summaryType)
    .eq("subject_id", subjectId)
    .maybeSingle();

  if (error) {
    console.error("[ai] getCachedSummary failed", error.message);
    return null;
  }
  if (!data) return null;
  return { content: data.content, generatedAt: data.generated_at };
}

async function upsertSummary(
  supabase: SupabaseClient,
  userId: string,
  summaryType: SummaryType,
  subjectId: string,
  content: string
): Promise<void> {
  const { error } = await supabase
    .from("ai_summaries")
    .upsert(
      {
        user_id: userId,
        summary_type: summaryType,
        subject_id: subjectId,
        content,
        model: MODEL,
        generated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,summary_type,subject_id" }
    );

  if (error) console.error("[ai] upsertSummary failed", error.message);
}

function describeGenerationError(err: unknown): string {
  if (err instanceof GeminiKeyMissingError) return "No Gemini API key set. Add one in Settings.";
  if (err instanceof GeminiAPIError) return "AI summary unavailable right now. Try again later.";
  throw err;
}

export async function generateRunSummary(activityId: string, force = false): Promise<SummaryActionResult> {
  const { supabase, user } = await getSession();
  if (!user) return { content: null, error: "Not authenticated", skipped: false };

  if (!force) {
    const cached = await getCachedSummary(supabase, user.id, "run", activityId);
    if (cached) return { content: cached.content, error: null, skipped: false };
  }

  const { activity } = await getActivityWithSets(activityId);
  if (!activity) return { content: null, error: "Activity not found", skipped: false };

  const { data: profile } = await supabase
    .from("profiles")
    .select("hr_zones, hr_zone_method, max_heart_rate, strava_hr_zones, pace_zones")
    .eq("id", user.id)
    .maybeSingle();

  const hrZones = resolveActiveHRZones(profile);
  const paceZones = normalizePaceZones(profile?.pace_zones);

  const classification = classifyEffort(activity, hrZones, paceZones);
  if (!isRunEligibleForSummary({ distance: activity.distance ?? 0, duration: activity.duration ?? 0, tier: classification.tier })) {
    return { content: null, error: null, skipped: true };
  }

  try {
    const window = await getRunTrailingWindow(activity, classification.tier);
    const prompt = buildRunPrompt(window);
    const content = await generateNarrative(user.id, prompt);
    await upsertSummary(supabase, user.id, "run", activityId, content);
    revalidatePath(`/activity/${activityId}`);
    return { content, error: null, skipped: false };
  } catch (err) {
    return { content: null, error: describeGenerationError(err), skipped: false };
  }
}

export async function generateWorkoutSummary(activityId: string, force = false): Promise<SummaryActionResult> {
  const { supabase, user } = await getSession();
  if (!user) return { content: null, error: "Not authenticated", skipped: false };

  if (!force) {
    const cached = await getCachedSummary(supabase, user.id, "workout", activityId);
    if (cached) return { content: cached.content, error: null, skipped: false };
  }

  const { sets } = await getActivityWithSets(activityId);
  if (sets.length === 0) return { content: null, error: "Workout not found", skipped: false };

  const exerciseCount = new Set(sets.map((s) => s.exercise_id)).size;
  if (!isWorkoutEligibleForSummary({ exerciseCount, totalSets: sets.length })) {
    return { content: null, error: null, skipped: true };
  }

  try {
    const window = await getWorkoutTrailingWindow(activityId);
    const prompt = buildWorkoutPrompt(window);
    const content = await generateNarrative(user.id, prompt);
    await upsertSummary(supabase, user.id, "workout", activityId, content);
    revalidatePath(`/activity/${activityId}`);
    return { content, error: null, skipped: false };
  } catch (err) {
    return { content: null, error: describeGenerationError(err), skipped: false };
  }
}

export async function generateWeeklySummary(weekStart: string, force = false): Promise<SummaryActionResult> {
  const { supabase, user } = await getSession();
  if (!user) return { content: null, error: "Not authenticated", skipped: false };

  if (!force) {
    const cached = await getCachedSummary(supabase, user.id, "weekly", weekStart);
    if (cached) return { content: cached.content, error: null, skipped: false };
  }

  try {
    const context = await getWeeklySummaryContext(weekStart);
    const prompt = buildWeeklyPrompt(context);
    const content = await generateNarrative(user.id, prompt);
    await upsertSummary(supabase, user.id, "weekly", weekStart, content);
    revalidatePath("/dashboard");
    return { content, error: null, skipped: false };
  } catch (err) {
    return { content: null, error: describeGenerationError(err), skipped: false };
  }
}
