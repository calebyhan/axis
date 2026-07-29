"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { generateChatReplyWithTools, GeminiAPIError, GeminiKeyMissingError } from "@/lib/gemini/client";
import {
  CREATE_GOAL_TOOL,
  executeCoachTool,
  finalizeCoachMessage,
  prepareCoachMessage,
} from "@/lib/coach/shared";
import type { CoachMessage, Goal, GoalMetric } from "@/types";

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

export async function getGoals(): Promise<{ goals: Goal[]; error: string | null }> {
  const { supabase, user } = await getSession();
  if (!user) return { goals: [], error: "Not authenticated" };

  const { data, error } = await supabase
    .from("goals")
    .select("*")
    .order("status", { ascending: true })
    .order("target_date", { ascending: true, nullsFirst: false });

  if (error) return { goals: [], error: error.message };
  return { goals: (data ?? []) as Goal[], error: null };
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

// Non-streaming send path — kept as a fallback for clients that can't consume the streaming
// route (src/app/api/coach/stream/route.ts), which CoachClient prefers when available. Shares
// all prep/persistence logic with that route via src/lib/coach/shared.ts.
export async function sendCoachMessage(
  conversationId: string,
  message: string
): Promise<{ reply: CoachMessage | null; error: string | null; goalCreated: string | null }> {
  const prepared = await prepareCoachMessage(conversationId, message);
  if (!prepared.ok) return { reply: null, error: prepared.error, goalCreated: null };
  const { supabase, userId, trimmed, history, systemPrompt } = prepared;

  try {
    const { text: replyText, toolCalls } = await generateChatReplyWithTools(
      userId,
      systemPrompt,
      history,
      [CREATE_GOAL_TOOL],
      (name, args) => executeCoachTool(name, args, userId, supabase),
      supabase
    );
    const createdGoal = toolCalls.find((call) => call.name === "create_goal" && call.response.success);
    const goalCreated = createdGoal ? String(createdGoal.response.title ?? "") : null;

    const finalized = await finalizeCoachMessage(supabase, conversationId, userId, trimmed, replyText);
    if ("error" in finalized) return { reply: null, error: finalized.error, goalCreated: null };

    return { reply: finalized.reply, error: null, goalCreated };
  } catch (err) {
    return { reply: null, error: describeCoachError(err), goalCreated: null };
  }
}
