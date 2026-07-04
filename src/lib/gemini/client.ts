import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
export const MODEL = "gemini-3.1-flash-lite";
const MAX_ERROR_BODY_LENGTH = 500;

export class GeminiAPIError extends Error {
  status: number;
  path: string;
  body: string | null;

  constructor(status: number, path: string, body: string | null) {
    super(`Gemini API error ${status}: ${path}`);
    this.name = "GeminiAPIError";
    this.status = status;
    this.path = path;
    this.body = body;
  }
}

export class GeminiKeyMissingError extends Error {
  constructor() {
    super("No Gemini API key found. Add one in Settings.");
    this.name = "GeminiKeyMissingError";
  }
}

async function getGeminiKey(userId: string, db?: SupabaseClient): Promise<string> {
  const supabase = db ?? await createClient();

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("gemini_api_key")
    .eq("id", userId)
    .single();

  if (error || !profile?.gemini_api_key) {
    throw new GeminiKeyMissingError();
  }

  return profile.gemini_api_key;
}

async function logUsageEvent(userId: string, totalTokens: number, db?: SupabaseClient): Promise<void> {
  const supabase = db ?? await createClient();
  const { error } = await supabase
    .from("ai_usage_events")
    .insert({ user_id: userId, model: MODEL, total_tokens: totalTokens });
  if (error) console.error("[gemini] logUsageEvent failed", error.message);
}

export interface ChatTurn {
  role: "user" | "model";
  text: string;
}

async function geminiGenerate(
  userId: string,
  contents: ChatTurn[],
  db: SupabaseClient | undefined,
  options: { systemInstruction?: string; maxOutputTokens?: number }
): Promise<string> {
  const key = await getGeminiKey(userId, db);
  const path = `/models/${MODEL}:generateContent`;
  const url = new URL(`${GEMINI_BASE}${path}`);
  url.searchParams.set("key", key);

  const res = await fetch(url.toString(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...(options.systemInstruction
        ? { systemInstruction: { parts: [{ text: options.systemInstruction }] } }
        : {}),
      contents: contents.map((turn) => ({ role: turn.role, parts: [{ text: turn.text }] })),
      generationConfig: { temperature: 0.4, maxOutputTokens: options.maxOutputTokens ?? 400 },
    }),
    next: { revalidate: 0 },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new GeminiAPIError(
      res.status,
      path,
      body ? body.slice(0, MAX_ERROR_BODY_LENGTH) : null
    );
  }

  const json = await res.json();
  const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;

  if (typeof text !== "string" || !text.trim()) {
    throw new GeminiAPIError(res.status, path, "empty response");
  }

  const totalTokens = json?.usageMetadata?.totalTokenCount;
  await logUsageEvent(userId, typeof totalTokens === "number" ? totalTokens : 0, db);

  return text.trim();
}

// `db` lets callers without a cookie-based session (webhook ingestion, background triggers)
// inject an admin client instead of relying on the request-scoped session client.
export async function generateNarrative(userId: string, prompt: string, db?: SupabaseClient): Promise<string> {
  return geminiGenerate(userId, [{ role: "user", text: prompt }], db, {});
}

export async function generateChatReply(
  userId: string,
  systemInstruction: string,
  history: ChatTurn[],
  db?: SupabaseClient
): Promise<string> {
  return geminiGenerate(userId, history, db, { systemInstruction, maxOutputTokens: 600 });
}
