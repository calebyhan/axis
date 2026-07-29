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

// ── Tool-calling (function calling) ─────────────────────────────────────────
// Separate code path from geminiGenerate/generateChatReply above — those are tuned to always
// resolve to plain text and are used by the narrative/weekly-summary/chat features, which never
// need tools. This path additionally has to handle a `functionCall` response part instead of
// text, so it can't share the same request/response shape.

export interface ToolFunctionDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolCallResult {
  name: string;
  args: Record<string, unknown>;
  response: Record<string, unknown>;
}

export interface ChatReplyWithTools {
  text: string;
  toolCalls: ToolCallResult[];
}

type GeminiPart =
  | { text: string }
  | { functionCall: { name: string; args?: Record<string, unknown> } }
  | { functionResponse: { name: string; response: Record<string, unknown> } };

interface GeminiRawTurn {
  role: "user" | "model";
  parts: GeminiPart[];
}

function isFunctionCallPart(part: GeminiPart): part is Extract<GeminiPart, { functionCall: unknown }> {
  return "functionCall" in part;
}

function partsToText(parts: GeminiPart[]): string {
  return parts.map((p) => ("text" in p ? p.text : "")).join("").trim();
}

async function geminiGenerateWithParts(
  userId: string,
  contents: GeminiRawTurn[],
  db: SupabaseClient | undefined,
  options: { systemInstruction?: string; maxOutputTokens?: number; tools?: ToolFunctionDeclaration[] }
): Promise<{ parts: GeminiPart[]; usageTokens: number }> {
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
      contents,
      ...(options.tools && options.tools.length > 0
        ? { tools: [{ functionDeclarations: options.tools }], toolConfig: { functionCallingConfig: { mode: "AUTO" } } }
        : {}),
      generationConfig: { temperature: 0.4, maxOutputTokens: options.maxOutputTokens ?? 600 },
    }),
    next: { revalidate: 0 },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new GeminiAPIError(res.status, path, body ? body.slice(0, MAX_ERROR_BODY_LENGTH) : null);
  }

  const json = await res.json();
  const parts: GeminiPart[] = json?.candidates?.[0]?.content?.parts ?? [];
  if (parts.length === 0) throw new GeminiAPIError(res.status, path, "empty response");

  const totalTokens = json?.usageMetadata?.totalTokenCount;
  return { parts, usageTokens: typeof totalTokens === "number" ? totalTokens : 0 };
}

// Runs one chat turn with tool access. If the model responds with a functionCall instead of
// text, `executeFn` runs it against the app and a second call is made with the function's
// result appended — capped at one round-trip (no chained/multi-step tool use), which is enough
// for a single-user app where tools are additive actions like "create a goal", not multi-step
// workflows.
export async function generateChatReplyWithTools(
  userId: string,
  systemInstruction: string,
  history: ChatTurn[],
  tools: ToolFunctionDeclaration[],
  executeFn: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>,
  db?: SupabaseClient
): Promise<ChatReplyWithTools> {
  const contents: GeminiRawTurn[] = history.map((turn) => ({ role: turn.role, parts: [{ text: turn.text }] }));
  const path = `/models/${MODEL}:generateContent`;

  const first = await geminiGenerateWithParts(userId, contents, db, { systemInstruction, maxOutputTokens: 600, tools });
  const functionCallPart = first.parts.find(isFunctionCallPart);

  if (!functionCallPart) {
    const text = partsToText(first.parts);
    await logUsageEvent(userId, first.usageTokens, db);
    if (!text) throw new GeminiAPIError(200, path, "empty text response");
    return { text, toolCalls: [] };
  }

  const { name, args } = functionCallPart.functionCall;
  const response = await executeFn(name, args ?? {});

  const followupContents: GeminiRawTurn[] = [
    ...contents,
    { role: "model", parts: [functionCallPart] },
    { role: "user", parts: [{ functionResponse: { name, response } }] },
  ];

  const second = await geminiGenerateWithParts(userId, followupContents, db, { systemInstruction, maxOutputTokens: 600, tools });
  await logUsageEvent(userId, first.usageTokens + second.usageTokens, db);

  const text = partsToText(second.parts);
  if (!text) throw new GeminiAPIError(200, path, "empty text response after tool call");

  return { text, toolCalls: [{ name, args: args ?? {}, response }] };
}

// ── Streaming ────────────────────────────────────────────────────────────────
// Gemini's `streamGenerateContent?alt=sse` returns one `data: {...}` line per Server-Sent
// Event, each carrying a *delta* of text (not the cumulative response so far) except for
// usageMetadata, which is cumulative — only the last chunk's value should be kept, never summed.
// There's no [DONE] sentinel; the stream just ends after the chunk with finishReason "STOP".

async function* streamGeminiParts(
  userId: string,
  contents: GeminiRawTurn[],
  db: SupabaseClient | undefined,
  options: { systemInstruction?: string; maxOutputTokens?: number; tools?: ToolFunctionDeclaration[] },
  usage: { tokens: number }
): AsyncGenerator<GeminiPart[]> {
  const key = await getGeminiKey(userId, db);
  const path = `/models/${MODEL}:streamGenerateContent`;
  const url = new URL(`${GEMINI_BASE}${path}`);
  url.searchParams.set("key", key);
  url.searchParams.set("alt", "sse");

  const res = await fetch(url.toString(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...(options.systemInstruction
        ? { systemInstruction: { parts: [{ text: options.systemInstruction }] } }
        : {}),
      contents,
      ...(options.tools && options.tools.length > 0
        ? { tools: [{ functionDeclarations: options.tools }], toolConfig: { functionCallingConfig: { mode: "AUTO" } } }
        : {}),
      generationConfig: { temperature: 0.4, maxOutputTokens: options.maxOutputTokens ?? 600 },
    }),
  });

  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => "");
    throw new GeminiAPIError(res.status, path, body ? body.slice(0, MAX_ERROR_BODY_LENGTH) : null);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const jsonStr = trimmed.slice(5).trim();
      if (!jsonStr) continue;

      let json: unknown;
      try {
        json = JSON.parse(jsonStr);
      } catch {
        continue;
      }

      const totalTokens = (json as { usageMetadata?: { totalTokenCount?: number } })?.usageMetadata?.totalTokenCount;
      if (typeof totalTokens === "number") usage.tokens = totalTokens;

      const parts: GeminiPart[] = (json as { candidates?: { content?: { parts?: GeminiPart[] } }[] })
        ?.candidates?.[0]?.content?.parts ?? [];
      if (parts.length > 0) yield parts;
    }
  }
}

export type CoachStreamEvent =
  | { type: "text"; text: string }
  | { type: "tool_call"; name: string; args: Record<string, unknown>; response: Record<string, unknown> };

// Streaming counterpart to generateChatReplyWithTools. If the model calls a tool, nothing is
// yielded until the tool has actually executed (a functionCall part arrives as one complete
// chunk, not incremental text, so there's nothing useful to stream early) — then a "tool_call"
// event is yielded immediately, followed by the streamed final reply from the follow-up call.
export async function* streamChatReplyWithTools(
  userId: string,
  systemInstruction: string,
  history: ChatTurn[],
  tools: ToolFunctionDeclaration[],
  executeFn: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>,
  db?: SupabaseClient
): AsyncGenerator<CoachStreamEvent> {
  const contents: GeminiRawTurn[] = history.map((turn) => ({ role: turn.role, parts: [{ text: turn.text }] }));
  const usage = { tokens: 0 };
  let functionCallPart: Extract<GeminiPart, { functionCall: unknown }> | null = null;
  let sawText = false;

  for await (const parts of streamGeminiParts(userId, contents, db, { systemInstruction, maxOutputTokens: 600, tools }, usage)) {
    for (const part of parts) {
      if (isFunctionCallPart(part)) {
        functionCallPart = part;
      } else if ("text" in part && part.text) {
        sawText = true;
        yield { type: "text", text: part.text };
      }
    }
  }

  if (!functionCallPart) {
    await logUsageEvent(userId, usage.tokens, db);
    if (!sawText) throw new GeminiAPIError(200, `/models/${MODEL}:streamGenerateContent`, "empty text response");
    return;
  }

  const { name, args } = functionCallPart.functionCall;
  const response = await executeFn(name, args ?? {});
  yield { type: "tool_call", name, args: args ?? {}, response };

  const followupContents: GeminiRawTurn[] = [
    ...contents,
    { role: "model", parts: [functionCallPart] },
    { role: "user", parts: [{ functionResponse: { name, response } }] },
  ];

  const usage2 = { tokens: 0 };
  let sawFollowupText = false;
  for await (const parts of streamGeminiParts(userId, followupContents, db, { systemInstruction, maxOutputTokens: 600, tools }, usage2)) {
    for (const part of parts) {
      if ("text" in part && part.text) {
        sawFollowupText = true;
        yield { type: "text", text: part.text };
      }
    }
  }

  await logUsageEvent(userId, usage.tokens + usage2.tokens, db);
  if (!sawFollowupText) throw new GeminiAPIError(200, `/models/${MODEL}:streamGenerateContent`, "empty text response after tool call");
}
