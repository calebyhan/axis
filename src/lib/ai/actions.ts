"use server";

import { getSession } from "@/lib/supabase/server";
import { runSummaryCore, workoutSummaryCore, weeklySummaryCore, type SummaryActionResult } from "@/lib/ai/generation";

export async function generateRunSummary(activityId: string, force = false): Promise<SummaryActionResult> {
  const { supabase, user } = await getSession();
  if (!user) return { content: null, error: "Not authenticated", skipped: false, generatedAt: null };
  return runSummaryCore(supabase, user.id, activityId, force);
}

export async function generateWorkoutSummary(activityId: string, force = false): Promise<SummaryActionResult> {
  const { supabase, user } = await getSession();
  if (!user) return { content: null, error: "Not authenticated", skipped: false, generatedAt: null };
  return workoutSummaryCore(supabase, user.id, activityId, force);
}

export async function generateWeeklySummary(weekStart: string, force = false): Promise<SummaryActionResult> {
  const { supabase, user } = await getSession();
  if (!user) return { content: null, error: "Not authenticated", skipped: false, generatedAt: null };
  return weeklySummaryCore(supabase, user.id, weekStart, force);
}
