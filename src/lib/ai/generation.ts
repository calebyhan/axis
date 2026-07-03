import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { generateNarrative, GeminiAPIError, GeminiKeyMissingError, MODEL } from "@/lib/gemini/client";
import { getWeeklySummaryContext } from "@/lib/queries/stats";
import { getActivityWithSets, getRunTrailingWindow, getWorkoutTrailingWindow } from "@/lib/queries/activity";
import { classifyEffort } from "@/lib/effort-classification";
import { isWorkoutEligibleForSummary } from "@/lib/ai/summary-eligibility";
import { resolveActiveHRZones } from "@/lib/hr-zones";
import { normalizePaceZones } from "@/lib/pace-zones";
import { buildWeeklyPrompt } from "@/lib/gemini/prompts/weekly";
import { buildRunPrompt } from "@/lib/gemini/prompts/run";
import { buildWorkoutPrompt } from "@/lib/gemini/prompts/workout";

export type SummaryType = "run" | "workout" | "weekly";

export interface SummaryActionResult {
  content: string | null;
  error: string | null;
  skipped: boolean;
  generatedAt: string | null;
}

export async function getCachedSummary(
  db: SupabaseClient,
  userId: string,
  summaryType: SummaryType,
  subjectId: string
): Promise<{ content: string; generatedAt: string } | null> {
  const { data, error } = await db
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
  db: SupabaseClient,
  userId: string,
  summaryType: SummaryType,
  subjectId: string,
  content: string
): Promise<string> {
  const generatedAt = new Date().toISOString();
  const { error } = await db
    .from("ai_summaries")
    .upsert(
      {
        user_id: userId,
        summary_type: summaryType,
        subject_id: subjectId,
        content,
        model: MODEL,
        generated_at: generatedAt,
      },
      { onConflict: "user_id,summary_type,subject_id" }
    );

  if (error) console.error("[ai] upsertSummary failed", error.message);
  return generatedAt;
}

function describeGenerationError(err: unknown): string {
  if (err instanceof GeminiKeyMissingError) return "No Gemini API key set. Add one in Settings.";
  if (err instanceof GeminiAPIError) return "AI summary unavailable right now. Try again later.";
  throw err;
}

export async function runSummaryCore(
  db: SupabaseClient,
  userId: string,
  activityId: string,
  force: boolean
): Promise<SummaryActionResult> {
  if (!force) {
    const cached = await getCachedSummary(db, userId, "run", activityId);
    if (cached) return { content: cached.content, error: null, skipped: false, generatedAt: cached.generatedAt };
  }

  const { activity } = await getActivityWithSets(activityId, db);
  if (!activity) return { content: null, error: "Activity not found", skipped: false, generatedAt: null };

  const { data: profile } = await db
    .from("profiles")
    .select("hr_zones, hr_zone_method, max_heart_rate, strava_hr_zones, pace_zones")
    .eq("id", userId)
    .maybeSingle();

  const hrZones = resolveActiveHRZones(profile);
  const paceZones = normalizePaceZones(profile?.pace_zones);

  const classification = classifyEffort(activity, hrZones, paceZones);

  try {
    const window = await getRunTrailingWindow(activity, classification.tier, 8, { db, userId });
    const prompt = buildRunPrompt(window);
    const content = await generateNarrative(userId, prompt, db);
    const generatedAt = await upsertSummary(db, userId, "run", activityId, content);
    revalidatePath(`/activity/${activityId}`);
    return { content, error: null, skipped: false, generatedAt };
  } catch (err) {
    return { content: null, error: describeGenerationError(err), skipped: false, generatedAt: null };
  }
}

export async function workoutSummaryCore(
  db: SupabaseClient,
  userId: string,
  activityId: string,
  force: boolean
): Promise<SummaryActionResult> {
  if (!force) {
    const cached = await getCachedSummary(db, userId, "workout", activityId);
    if (cached) return { content: cached.content, error: null, skipped: false, generatedAt: cached.generatedAt };
  }

  const { sets } = await getActivityWithSets(activityId, db);
  if (sets.length === 0) return { content: null, error: "Workout not found", skipped: false, generatedAt: null };

  const exerciseCount = new Set(sets.map((s) => s.exercise_id)).size;
  if (!isWorkoutEligibleForSummary({ exerciseCount, totalSets: sets.length })) {
    return { content: null, error: null, skipped: true, generatedAt: null };
  }

  try {
    const window = await getWorkoutTrailingWindow(activityId, 6, db);
    const prompt = buildWorkoutPrompt(window);
    const content = await generateNarrative(userId, prompt, db);
    const generatedAt = await upsertSummary(db, userId, "workout", activityId, content);
    revalidatePath(`/activity/${activityId}`);
    return { content, error: null, skipped: false, generatedAt };
  } catch (err) {
    return { content: null, error: describeGenerationError(err), skipped: false, generatedAt: null };
  }
}

export async function weeklySummaryCore(
  db: SupabaseClient,
  userId: string,
  weekStart: string,
  force: boolean
): Promise<SummaryActionResult> {
  if (!force) {
    const cached = await getCachedSummary(db, userId, "weekly", weekStart);
    if (cached) return { content: cached.content, error: null, skipped: false, generatedAt: cached.generatedAt };
  }

  try {
    const context = await getWeeklySummaryContext(weekStart);
    const prompt = buildWeeklyPrompt(context);
    const content = await generateNarrative(userId, prompt, db);
    const generatedAt = await upsertSummary(db, userId, "weekly", weekStart, content);
    revalidatePath("/dashboard");
    return { content, error: null, skipped: false, generatedAt };
  } catch (err) {
    return { content: null, error: describeGenerationError(err), skipped: false, generatedAt: null };
  }
}
