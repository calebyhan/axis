import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { getUserTimeZone } from "@/lib/queries/profile";
import { startOfWeekDateKey, zonedDateKey } from "@/lib/time-zone";
import { getWeeklySummaryContext, type WeeklySummaryContext } from "@/lib/queries/stats";
import type { Goal } from "@/types";

export interface CoachContext {
  goals: Goal[];
  weekly: WeeklySummaryContext;
}

export async function getActiveGoals(db?: SupabaseClient, userId?: string): Promise<Goal[]> {
  const supabase = db ?? await createClient();
  let query = supabase
    .from("goals")
    .select("*")
    .eq("status", "active")
    .order("target_date", { ascending: true, nullsFirst: false });

  if (userId) query = query.eq("user_id", userId);

  const { data, error } = await query;
  if (error) {
    console.error("[query] getActiveGoals failed", error.message);
    return [];
  }
  return data ?? [];
}

// Assembles the context the coach chat reasons over: active goals plus the same
// cross-domain weekly numbers (load, adherence, body weight, PRs) used by the weekly
// AI summary, so the coach never has to re-derive arithmetic the app already computed.
export async function getCoachContext(db?: SupabaseClient, userId?: string): Promise<CoachContext> {
  const supabase = db ?? await createClient();
  const timeZone = await getUserTimeZone();
  const weekStart = startOfWeekDateKey(zonedDateKey(new Date(), timeZone));

  const [goals, weekly] = await Promise.all([
    getActiveGoals(supabase, userId),
    getWeeklySummaryContext(weekStart),
  ]);

  return { goals, weekly };
}
