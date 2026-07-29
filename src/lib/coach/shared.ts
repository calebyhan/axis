import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSession } from "@/lib/supabase/server";
import { getGeminiUsageSummary } from "@/lib/gemini/usage";
import { getCoachContext } from "@/lib/queries/coach";
import { buildCoachSystemPrompt } from "@/lib/gemini/prompts/coach";
import type { ChatTurn, ToolFunctionDeclaration } from "@/lib/gemini/client";
import type { CoachMessage, GoalMetric } from "@/types";

// Shared between the non-streaming server action (src/app/(tabs)/coach/actions.ts) and the
// streaming route handler (src/app/api/coach/stream/route.ts) — everything up to and including
// the actual Gemini call is identical between the two; they only diverge in how the reply text
// is produced/delivered (single response vs. token-by-token).

export const MAX_MESSAGE_LENGTH = 2000;
export const HISTORY_TURN_LIMIT = 20;

export const VALID_GOAL_METRICS: GoalMetric[] = [
  "5k_time",
  "10k_time",
  "half_marathon_time",
  "marathon_time",
  "ftp",
  "bench_1rm",
  "squat_1rm",
  "deadlift_1rm",
  "overhead_press_1rm",
  "body_weight",
  "weekly_run_volume",
  "weekly_strength_sessions",
  "custom",
];

// Only additive tools for now — no delete/status-change via chat. A misread "abandon my goal"
// silently discarding progress is a worse failure mode than the model occasionally creating a
// goal the athlete has to delete manually.
export const CREATE_GOAL_TOOL: ToolFunctionDeclaration = {
  name: "create_goal",
  description:
    "Creates a new training goal for the athlete. Only call this when the athlete has clearly asked you to set, add, save, or start tracking a specific goal — not for hypothetical discussion of what a goal could be.",
  parameters: {
    type: "object",
    properties: {
      title: { type: "string", description: "Short goal title, e.g. 'Sub-20 5K'" },
      description: { type: "string", description: "Optional extra context or notes about the goal" },
      metric: {
        type: "string",
        enum: VALID_GOAL_METRICS,
        description: "Which metric this goal tracks, if any. Omit if it doesn't map to one of these.",
      },
      target_value: { type: "number", description: "Numeric target value, if applicable" },
      target_unit: { type: "string", description: "Unit for target_value, e.g. 'min', 'lbs', 'kg'" },
      target_date: { type: "string", description: "Target date in YYYY-MM-DD format, if the athlete gave one" },
    },
    required: ["title"],
  },
};

export async function executeCoachTool(
  name: string,
  args: Record<string, unknown>,
  userId: string,
  supabase: SupabaseClient
): Promise<Record<string, unknown>> {
  if (name !== "create_goal") return { success: false, error: `Unknown tool: ${name}` };

  const title = typeof args.title === "string" ? args.title.trim() : "";
  if (!title) return { success: false, error: "title is required" };

  const metric = typeof args.metric === "string" && VALID_GOAL_METRICS.includes(args.metric as GoalMetric)
    ? (args.metric as GoalMetric)
    : null;

  const { data, error } = await supabase
    .from("goals")
    .insert({
      user_id: userId,
      title,
      description: typeof args.description === "string" ? args.description.trim() || null : null,
      metric,
      target_value: typeof args.target_value === "number" ? args.target_value : null,
      target_unit: typeof args.target_unit === "string" ? args.target_unit.trim() || null : null,
      target_date: typeof args.target_date === "string" ? args.target_date : null,
    })
    .select("id, title")
    .single();

  if (error) return { success: false, error: error.message };
  revalidatePath("/coach");
  return { success: true, goalId: data.id, title: data.title };
}

export interface PreparedCoachMessage {
  supabase: SupabaseClient;
  userId: string;
  conversationId: string;
  trimmed: string;
  history: ChatTurn[];
  systemPrompt: string;
}

export type PrepareCoachMessageResult =
  | ({ ok: true } & PreparedCoachMessage)
  | { ok: false; error: string };

// Auth, validation, rate limiting, persisting the user's turn, loading history, and building the
// system prompt — everything before the actual Gemini call. Shared so the streaming and
// non-streaming send paths can't drift on any of this.
export async function prepareCoachMessage(conversationId: string, message: string): Promise<PrepareCoachMessageResult> {
  const { supabase, user } = await getSession();
  if (!user) return { ok: false, error: "Not authenticated" };

  const trimmed = message.trim();
  if (!trimmed) return { ok: false, error: "Message is empty" };
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    return { ok: false, error: `Message is too long (max ${MAX_MESSAGE_LENGTH} characters).` };
  }

  const { data: conversation } = await supabase
    .from("coach_conversations")
    .select("id")
    .eq("id", conversationId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!conversation) return { ok: false, error: "Conversation not found" };

  const usage = await getGeminiUsageSummary(user.id);
  if (usage.requestsLastMinute >= usage.limits.requestsPerMinute) {
    return { ok: false, error: "You're sending messages too quickly. Wait a moment and try again." };
  }
  if (usage.requestsToday >= usage.limits.requestsPerDay) {
    return { ok: false, error: "Daily AI request limit reached. Try again tomorrow." };
  }

  const { error: insertUserError } = await supabase
    .from("coach_messages")
    .insert({ conversation_id: conversationId, user_id: user.id, role: "user", content: trimmed });
  if (insertUserError) return { ok: false, error: insertUserError.message };

  const { data: historyRows, error: historyError } = await supabase
    .from("coach_messages")
    .select("role, content, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });
  if (historyError) return { ok: false, error: historyError.message };

  const history: ChatTurn[] = (historyRows ?? [])
    .slice(-HISTORY_TURN_LIMIT)
    .map((row) => ({ role: row.role === "assistant" ? "model" : "user", text: row.content }));

  const context = await getCoachContext(supabase, user.id);
  const systemPrompt = buildCoachSystemPrompt(context);

  return { ok: true, supabase, userId: user.id, conversationId, trimmed, history, systemPrompt };
}

// Persists the assistant's reply, bumps the conversation's updated_at, and titles a fresh
// conversation from the user's first message if it doesn't have one yet. Shared tail-end of both
// send paths, run once the full reply text is known.
export async function finalizeCoachMessage(
  supabase: SupabaseClient,
  conversationId: string,
  userId: string,
  trimmed: string,
  replyText: string
): Promise<{ reply: CoachMessage } | { error: string }> {
  const { data: assistantRow, error: insertAssistantError } = await supabase
    .from("coach_messages")
    .insert({ conversation_id: conversationId, user_id: userId, role: "assistant", content: replyText })
    .select("*")
    .single();
  if (insertAssistantError) return { error: insertAssistantError.message };

  await supabase
    .from("coach_conversations")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", conversationId);

  const { data: conversationRow } = await supabase
    .from("coach_conversations")
    .select("title")
    .eq("id", conversationId)
    .maybeSingle();
  if (!conversationRow?.title) {
    await supabase
      .from("coach_conversations")
      .update({ title: trimmed.slice(0, 60) })
      .eq("id", conversationId);
  }

  revalidatePath("/coach");
  return { reply: assistantRow as CoachMessage };
}
