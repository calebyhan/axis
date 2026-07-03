import { createClient } from "@/lib/supabase/server";
import { MODEL } from "@/lib/gemini/client";

// Free-tier limits for the model this app uses (gemini-3.1-flash-lite).
export const RATE_LIMITS = {
  requestsPerMinute: 15,
  tokensPerMinute: 250_000,
  requestsPerDay: 500,
} as const;

export interface GeminiUsageSummary {
  requestsLastMinute: number;
  tokensLastMinute: number;
  requestsToday: number;
  limits: typeof RATE_LIMITS;
}

// Rolling-window usage (not a fixed daily reset) — a close approximation of Gemini's own
// limit windows, good enough for a single-user personal dashboard.
export async function getGeminiUsageSummary(userId: string): Promise<GeminiUsageSummary> {
  const now = Date.now();
  const oneMinuteAgo = new Date(now - 60 * 1000).toISOString();
  const oneDayAgo = new Date(now - 24 * 60 * 60 * 1000).toISOString();

  const supabase = await createClient();
  const [{ data: lastMinuteRows, error: minuteError }, { count: requestsToday, error: dayError }] = await Promise.all([
    supabase
      .from("ai_usage_events")
      .select("total_tokens")
      .eq("user_id", userId)
      .eq("model", MODEL)
      .gte("created_at", oneMinuteAgo),
    supabase
      .from("ai_usage_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("model", MODEL)
      .gte("created_at", oneDayAgo),
  ]);

  if (minuteError) console.error("[gemini] getGeminiUsageSummary minute query failed", minuteError.message);
  if (dayError) console.error("[gemini] getGeminiUsageSummary day query failed", dayError.message);

  return {
    requestsLastMinute: lastMinuteRows?.length ?? 0,
    tokensLastMinute: (lastMinuteRows ?? []).reduce((sum, row) => sum + (row.total_tokens ?? 0), 0),
    requestsToday: requestsToday ?? 0,
    limits: RATE_LIMITS,
  };
}
