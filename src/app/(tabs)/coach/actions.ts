"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { generateChatReply, GeminiAPIError, GeminiKeyMissingError, type ChatTurn } from "@/lib/gemini/client";
import { getGeminiUsageSummary } from "@/lib/gemini/usage";
import { getCoachContext } from "@/lib/queries/coach";
import { buildCoachSystemPrompt } from "@/lib/gemini/prompts/coach";
import type { CoachMessage, Goal, GoalMetric } from "@/types";

const MAX_MESSAGE_LENGTH = 2000;
const HISTORY_TURN_LIMIT = 20;

interface GoalPayload {
  title: string;
  description?: string | null;
  metric?: GoalMetric | null;
  target_value?: number | null;
  target_unit?: string | null;
  target_date?: string | null;
}

export async function createGoal(payload: GoalPayload): Promise<{ error: string | null }> {
  const { supabase, user } = await getSession();
  if (!user) return { error: "Not authenticated" };

  const title = payload.title.trim();
  if (!title) return { error: "Title is required" };

  const { error } = await supabase.from("goals").insert({
    user_id: user.id,
    title,
    description: payload.description?.trim() || null,
    metric: payload.metric || null,
    target_value: payload.target_value ?? null,
    target_unit: payload.target_unit?.trim() || null,
    target_date: payload.target_date || null,
  });

  if (error) return { error: error.message };
  revalidatePath("/coach");
  return { error: null };
}

export async function updateGoalStatus(
  goalId: string,
  status: Goal["status"]
): Promise<{ error: string | null }> {
  const { supabase, user } = await getSession();
  if (!user) return { error: "Not authenticated" };

  const { error } = await supabase
    .from("goals")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", goalId)
    .eq("user_id", user.id);

  if (error) return { error: error.message };
  revalidatePath("/coach");
  return { error: null };
}

export async function deleteGoal(goalId: string): Promise<{ error: string | null }> {
  const { supabase, user } = await getSession();
  if (!user) return { error: "Not authenticated" };

  const { error } = await supabase.from("goals").delete().eq("id", goalId).eq("user_id", user.id);

  if (error) return { error: error.message };
  revalidatePath("/coach");
  return { error: null };
}

export async function getConversationMessages(
  conversationId: string
): Promise<{ messages: CoachMessage[]; error: string | null }> {
  const { supabase, user } = await getSession();
  if (!user) return { messages: [], error: "Not authenticated" };

  const { data: conversation } = await supabase
    .from("coach_conversations")
    .select("id")
    .eq("id", conversationId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!conversation) return { messages: [], error: "Conversation not found" };

  const { data, error } = await supabase
    .from("coach_messages")
    .select("*")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });

  if (error) return { messages: [], error: error.message };
  return { messages: (data ?? []) as CoachMessage[], error: null };
}

export async function createConversation(): Promise<{ id: string | null; error: string | null }> {
  const { supabase, user } = await getSession();
  if (!user) return { id: null, error: "Not authenticated" };

  const { data, error } = await supabase
    .from("coach_conversations")
    .insert({ user_id: user.id })
    .select("id")
    .single();

  if (error) return { id: null, error: error.message };
  revalidatePath("/coach");
  return { id: data.id, error: null };
}

export async function deleteConversation(conversationId: string): Promise<{ error: string | null }> {
  const { supabase, user } = await getSession();
  if (!user) return { error: "Not authenticated" };

  const { error } = await supabase
    .from("coach_conversations")
    .delete()
    .eq("id", conversationId)
    .eq("user_id", user.id);

  if (error) return { error: error.message };
  revalidatePath("/coach");
  return { error: null };
}

function describeCoachError(err: unknown): string {
  if (err instanceof GeminiKeyMissingError) return "No Gemini API key set. Add one in Settings.";
  if (err instanceof GeminiAPIError) return "The coach is unavailable right now. Try again later.";
  throw err;
}

export async function sendCoachMessage(
  conversationId: string,
  message: string
): Promise<{ reply: CoachMessage | null; error: string | null }> {
  const { supabase, user } = await getSession();
  if (!user) return { reply: null, error: "Not authenticated" };

  const trimmed = message.trim();
  if (!trimmed) return { reply: null, error: "Message is empty" };
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    return { reply: null, error: `Message is too long (max ${MAX_MESSAGE_LENGTH} characters).` };
  }

  const { data: conversation } = await supabase
    .from("coach_conversations")
    .select("id")
    .eq("id", conversationId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!conversation) return { reply: null, error: "Conversation not found" };

  const usage = await getGeminiUsageSummary(user.id);
  if (usage.requestsLastMinute >= usage.limits.requestsPerMinute) {
    return { reply: null, error: "You're sending messages too quickly. Wait a moment and try again." };
  }
  if (usage.requestsToday >= usage.limits.requestsPerDay) {
    return { reply: null, error: "Daily AI request limit reached. Try again tomorrow." };
  }

  const { error: insertUserError } = await supabase
    .from("coach_messages")
    .insert({ conversation_id: conversationId, user_id: user.id, role: "user", content: trimmed });
  if (insertUserError) return { reply: null, error: insertUserError.message };

  const { data: historyRows, error: historyError } = await supabase
    .from("coach_messages")
    .select("role, content, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });
  if (historyError) return { reply: null, error: historyError.message };

  const history: ChatTurn[] = (historyRows ?? [])
    .slice(-HISTORY_TURN_LIMIT)
    .map((row) => ({ role: row.role === "assistant" ? "model" : "user", text: row.content }));

  try {
    const context = await getCoachContext(supabase, user.id);
    const systemPrompt = buildCoachSystemPrompt(context);
    const replyText = await generateChatReply(user.id, systemPrompt, history, supabase);

    const { data: assistantRow, error: insertAssistantError } = await supabase
      .from("coach_messages")
      .insert({ conversation_id: conversationId, user_id: user.id, role: "assistant", content: replyText })
      .select("*")
      .single();
    if (insertAssistantError) return { reply: null, error: insertAssistantError.message };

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
    return { reply: assistantRow as CoachMessage, error: null };
  } catch (err) {
    return { reply: null, error: describeCoachError(err) };
  }
}
