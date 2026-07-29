import { NextRequest } from "next/server";
import { GeminiAPIError, GeminiKeyMissingError, streamChatReplyWithTools } from "@/lib/gemini/client";
import { CREATE_GOAL_TOOL, executeCoachTool, finalizeCoachMessage, prepareCoachMessage } from "@/lib/coach/shared";

export const runtime = "nodejs";

const textEncoder = new TextEncoder();

function encodeLine(obj: unknown): string {
  return `${JSON.stringify(obj)}\n`;
}

function enqueueLine(controller: ReadableStreamDefaultController<Uint8Array>, obj: unknown): void {
  controller.enqueue(textEncoder.encode(encodeLine(obj)));
}

// Streaming counterpart to sendCoachMessage (src/app/(tabs)/coach/actions.ts) — same
// auth/rate-limit/context prep via src/lib/coach/shared.ts, but relays the reply as newline-
// delimited JSON events as tokens arrive instead of waiting for the full response. A Route
// Handler rather than a Server Action, since server actions aren't a good fit for token-by-token
// streaming to the client.
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(encodeLine({ type: "error", message: "Invalid request body" }), { status: 400 });
  }

  const conversationId = typeof (body as { conversationId?: unknown })?.conversationId === "string"
    ? (body as { conversationId: string }).conversationId
    : "";
  const message = typeof (body as { message?: unknown })?.message === "string"
    ? (body as { message: string }).message
    : "";

  const prepared = await prepareCoachMessage(conversationId, message);
  if (!prepared.ok) {
    return new Response(encodeLine({ type: "error", message: prepared.error }), {
      headers: { "Content-Type": "application/x-ndjson" },
    });
  }
  const { supabase, userId, trimmed, history, systemPrompt } = prepared;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let fullText = "";
      let goalCreated: string | null = null;

      try {
        for await (const event of streamChatReplyWithTools(
          userId,
          systemPrompt,
          history,
          [CREATE_GOAL_TOOL],
          (name, args) => executeCoachTool(name, args, userId, supabase),
          supabase
        )) {
          if (event.type === "text") {
            fullText += event.text;
            enqueueLine(controller, { type: "text", text: event.text });
          } else if (event.type === "tool_call") {
            if (event.name === "create_goal" && event.response.success) {
              goalCreated = String(event.response.title ?? "");
            }
            enqueueLine(controller, { type: "tool_call", name: event.name });
          }
        }

        const finalized = await finalizeCoachMessage(supabase, conversationId, userId, trimmed, fullText);
        if ("error" in finalized) {
          enqueueLine(controller, { type: "error", message: finalized.error });
        } else {
          enqueueLine(controller, { type: "done", reply: finalized.reply, goalCreated });
        }
      } catch (err) {
        const message = err instanceof GeminiKeyMissingError
          ? "No Gemini API key set. Add one in Settings."
          : err instanceof GeminiAPIError
            ? "The coach is unavailable right now. Try again later."
            : "Something went wrong.";
        enqueueLine(controller, { type: "error", message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-cache" },
  });
}
