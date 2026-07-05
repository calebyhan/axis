import { createAdminClient } from "@/lib/supabase/server";

export interface WeeklyStatsEntry {
  week_start: string;
  data: Record<string, unknown>;
}

export async function getWeeklyStats(
  supabase: ReturnType<typeof createAdminClient>,
  userId: string,
  weeks: number
): Promise<WeeklyStatsEntry[]> {
  const { data, error } = await supabase
    .from("weekly_summaries")
    .select("week_start, data")
    .eq("user_id", userId)
    .order("week_start", { ascending: false })
    .limit(weeks);

  if (error) throw new Error(error.message);
  return data ?? [];
}
