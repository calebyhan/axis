"use client";

import { useState, useTransition, type Dispatch, type SetStateAction } from "react";
import Link from "next/link";
import {
  createConversation,
  createGoal,
  deleteConversation,
  deleteGoal,
  getConversationMessages,
  getGoals,
  sendCoachMessage,
  updateGoalStatus,
} from "@/app/(tabs)/coach/actions";
import type { CoachConversation, CoachMessage, Goal, GoalMetric, GoalStatus } from "@/types";

type Tab = "chat" | "goals";

interface CoachStreamCallbacks {
  onTextDelta: (delta: string) => void;
  onDone: (reply: CoachMessage, goalCreated: string | null) => void;
  onError: (message: string) => void;
}

// Consumes the newline-delimited JSON stream from /api/coach/stream (src/app/api/coach/stream/route.ts).
// Throws if the request/stream itself fails so the caller can fall back to the non-streaming
// sendCoachMessage server action; a well-formed "error" event is reported via onError instead,
// since that's a normal application-level failure (rate limit, missing key), not a transport one.
async function streamCoachMessage(conversationId: string, message: string, callbacks: CoachStreamCallbacks): Promise<void> {
  const res = await fetch("/api/coach/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId, message }),
  });
  if (!res.ok || !res.body) throw new Error(`Streaming request failed (${res.status})`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let settled = false;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line) as
        | { type: "text"; text: string }
        | { type: "tool_call"; name: string }
        | { type: "done"; reply: CoachMessage; goalCreated: string | null }
        | { type: "error"; message: string };

      if (event.type === "text") callbacks.onTextDelta(event.text);
      else if (event.type === "done") {
        settled = true;
        callbacks.onDone(event.reply, event.goalCreated);
      } else if (event.type === "error") {
        settled = true;
        callbacks.onError(event.message);
      }
    }
  }

  if (!settled) throw new Error("Stream ended without a final response");
}

const GOAL_METRICS: { value: GoalMetric; label: string }[] = [
  { value: "5k_time", label: "5K time" },
  { value: "10k_time", label: "10K time" },
  { value: "half_marathon_time", label: "Half marathon time" },
  { value: "marathon_time", label: "Marathon time" },
  { value: "ftp", label: "FTP" },
  { value: "bench_1rm", label: "Bench press 1RM" },
  { value: "squat_1rm", label: "Squat 1RM" },
  { value: "deadlift_1rm", label: "Deadlift 1RM" },
  { value: "overhead_press_1rm", label: "Overhead press 1RM" },
  { value: "body_weight", label: "Body weight" },
  { value: "weekly_run_volume", label: "Weekly run volume" },
  { value: "weekly_strength_sessions", label: "Weekly strength sessions" },
  { value: "custom", label: "Custom" },
];

interface Props {
  geminiKeySet: boolean;
  initialGoals: Goal[];
  initialConversations: CoachConversation[];
  initialActiveConversationId: string | null;
  initialMessages: CoachMessage[];
}

export function CoachClient({
  geminiKeySet,
  initialGoals,
  initialConversations,
  initialActiveConversationId,
  initialMessages,
}: Props) {
  const [tab, setTab] = useState<Tab>("chat");
  const [goals, setGoals] = useState(initialGoals);

  if (!geminiKeySet) {
    return (
      <div className="card p-4 flex flex-col gap-2">
        <div className="font-medium text-sm">No Gemini API key set</div>
        <p className="text-xs text-muted">
          The coach uses your own free Gemini API key, same as AI summaries.
        </p>
        <Link
          href="/settings"
          className="text-xs text-accent underline underline-offset-2 w-fit"
        >
          Add a key in Settings
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-4 border-b border-border" role="tablist" aria-label="Coach sections">
        {(["chat", "goals"] as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`shrink-0 pb-2 text-sm font-medium border-b-2 transition-colors -mb-px capitalize ${
              tab === t ? "border-accent text-white" : "border-transparent text-muted"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "chat" ? (
        <ChatPanel
          initialConversations={initialConversations}
          initialActiveConversationId={initialActiveConversationId}
          initialMessages={initialMessages}
          onGoalsChanged={setGoals}
        />
      ) : (
        <GoalsPanel goals={goals} setGoals={setGoals} />
      )}
    </div>
  );
}

function ChatPanel({
  initialConversations,
  initialActiveConversationId,
  initialMessages,
  onGoalsChanged,
}: {
  initialConversations: CoachConversation[];
  initialActiveConversationId: string | null;
  initialMessages: CoachMessage[];
  onGoalsChanged: (goals: Goal[]) => void;
}) {
  const [conversations, setConversations] = useState(initialConversations);
  const [activeId, setActiveId] = useState(initialActiveConversationId);
  const [messages, setMessages] = useState(initialMessages);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [goalNotice, setGoalNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [loadingMessages, setLoadingMessages] = useState(false);

  async function loadConversation(id: string) {
    setActiveId(id);
    setError(null);
    setLoadingMessages(true);
    try {
      const result = await getConversationMessages(id);
      if (result.error) {
        setError(result.error);
        return;
      }
      setMessages(result.messages);
    } finally {
      setLoadingMessages(false);
    }
  }

  function handleNewConversation() {
    startTransition(async () => {
      const result = await createConversation();
      if (result.error || !result.id) {
        setError(result.error ?? "Could not start a new conversation");
        return;
      }
      setConversations((prev) => [
        { id: result.id!, user_id: "", title: null, kind: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
        ...prev,
      ]);
      setActiveId(result.id);
      setMessages([]);
    });
  }

  function handleDeleteConversation(id: string) {
    startTransition(async () => {
      const result = await deleteConversation(id);
      if (result.error) {
        setError(result.error);
        return;
      }
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeId === id) {
        setActiveId(null);
        setMessages([]);
      }
    });
  }

  function handleSend() {
    const text = draft.trim();
    if (!text || pending) return;

    setError(null);

    startTransition(async () => {
      let conversationId = activeId;
      if (!conversationId) {
        const result = await createConversation();
        if (result.error || !result.id) {
          setError(result.error ?? "Could not start a new conversation");
          return;
        }
        conversationId = result.id;
        setActiveId(conversationId);
        setConversations((prev) => [
          { id: conversationId!, user_id: "", title: null, kind: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
          ...prev,
        ]);
      }

      const optimisticUser: CoachMessage = {
        id: `pending-${Date.now()}`,
        conversation_id: conversationId,
        role: "user",
        content: text,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUser]);
      setDraft("");
      setGoalNotice(null);

      async function refreshGoalsIfCreated(goalCreated: string | null) {
        if (!goalCreated) return;
        setGoalNotice(`Added goal: ${goalCreated}`);
        const goalsResult = await getGoals();
        if (!goalsResult.error) onGoalsChanged(goalsResult.goals);
      }

      function bumpConversation() {
        setConversations((prev) =>
          prev
            .map((c) => (c.id === conversationId ? { ...c, updated_at: new Date().toISOString(), title: c.title ?? text.slice(0, 60) } : c))
            .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
        );
      }

      const assistantId = `pending-assistant-${Date.now()}`;
      let streamedOk = false;

      try {
        setMessages((prev) => [
          ...prev,
          { id: assistantId, conversation_id: conversationId!, role: "assistant", content: "", created_at: new Date().toISOString() },
        ]);
        let accumulated = "";

        await streamCoachMessage(conversationId, text, {
          onTextDelta: (delta) => {
            accumulated += delta;
            setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: accumulated } : m)));
          },
          onDone: (reply, goalCreated) => {
            streamedOk = true;
            setMessages((prev) => prev.map((m) => (m.id === assistantId ? reply : m)));
            bumpConversation();
            void refreshGoalsIfCreated(goalCreated);
          },
          onError: (message) => {
            streamedOk = true;
            setMessages((prev) => prev.filter((m) => m.id !== assistantId));
            setError(message);
          },
        });

        if (streamedOk) return;
      } catch {
        // Streaming transport failed (network hiccup, older browser, etc.) — fall through to
        // the non-streaming server action below rather than surfacing an error.
      }

      setMessages((prev) => prev.filter((m) => m.id !== assistantId));

      const result = await sendCoachMessage(conversationId, text);
      if (result.error || !result.reply) {
        setError(result.error ?? "Something went wrong");
        return;
      }
      setMessages((prev) => [...prev, result.reply!]);
      bumpConversation();
      await refreshGoalsIfCreated(result.goalCreated);
    });
  }

  return (
    <div className="flex flex-col gap-3 md:flex-row md:gap-4">
      <div className="md:w-56 shrink-0 flex flex-col gap-2">
        <button
          type="button"
          onClick={handleNewConversation}
          disabled={pending}
          className="w-full border border-border py-2 rounded-lg text-sm text-muted hover:text-white transition-colors disabled:opacity-50"
        >
          New conversation
        </button>
        <div className="flex flex-row md:flex-col gap-1 overflow-x-auto md:overflow-visible">
          {conversations.map((c) => (
            <div key={c.id} className="group flex items-center gap-1 shrink-0 md:shrink">
              <button
                type="button"
                onClick={() => void loadConversation(c.id)}
                className={`flex-1 text-left text-xs px-3 py-2 rounded-lg truncate transition-colors ${
                  activeId === c.id ? "bg-white/[0.08] text-white" : "text-muted hover:text-white"
                }`}
              >
                {c.title || "New conversation"}
              </button>
              <button
                type="button"
                aria-label="Delete conversation"
                onClick={() => handleDeleteConversation(c.id)}
                className="hidden group-hover:block text-white/30 hover:text-red-400 text-xs px-1"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="card p-4 flex-1 flex flex-col gap-3 min-h-[420px]">
        <div className="flex-1 flex flex-col gap-3 overflow-y-auto max-h-[55vh]">
          {loadingMessages ? (
            <div className="text-xs text-muted">Loading…</div>
          ) : messages.length === 0 ? (
            <div className="text-sm text-muted">
              Ask about your training, adherence, or progress toward your goals.
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-line ${
                  m.role === "user"
                    ? "self-end bg-accent text-black"
                    : "self-start bg-white/[0.05] text-white/90"
                }`}
              >
                {m.content}
              </div>
            ))
          )}
        </div>

        {goalNotice && <p className="text-[11px] text-accent">{goalNotice}</p>}
        {error && <p className="text-[11px] text-red-400">{error}</p>}

        <div className="flex gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Ask your coach…"
            rows={1}
            className="flex-1 resize-none rounded-lg border border-border bg-white/[0.03] px-3 py-2 text-sm text-white placeholder:text-white/30"
          />
          <button
            type="button"
            onClick={handleSend}
            disabled={pending || !draft.trim()}
            className="shrink-0 px-4 rounded-lg text-sm font-medium bg-accent text-black disabled:opacity-40"
          >
            {pending ? "…" : "Send"}
          </button>
        </div>
      </div>
    </div>
  );
}

function GoalsPanel({ goals, setGoals }: { goals: Goal[]; setGoals: Dispatch<SetStateAction<Goal[]>> }) {
  const [showForm, setShowForm] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [metric, setMetric] = useState<GoalMetric | "">("");
  const [targetValue, setTargetValue] = useState("");
  const [targetUnit, setTargetUnit] = useState("");
  const [targetDate, setTargetDate] = useState("");

  function resetForm() {
    setTitle("");
    setDescription("");
    setMetric("");
    setTargetValue("");
    setTargetUnit("");
    setTargetDate("");
  }

  function handleCreate() {
    if (!title.trim()) {
      setError("Title is required");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await createGoal({
        title,
        description: description || null,
        metric: metric || null,
        target_value: targetValue ? Number(targetValue) : null,
        target_unit: targetUnit || null,
        target_date: targetDate || null,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      setGoals((prev) => [
        {
          id: `pending-${Date.now()}`,
          user_id: "",
          title,
          description: description || null,
          metric: (metric || null) as GoalMetric | null,
          target_value: targetValue ? Number(targetValue) : null,
          target_unit: targetUnit || null,
          target_date: targetDate || null,
          status: "active",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        ...prev,
      ]);
      resetForm();
      setShowForm(false);
    });
  }

  function handleStatus(id: string, status: GoalStatus) {
    startTransition(async () => {
      const result = await updateGoalStatus(id, status);
      if (result.error) {
        setError(result.error);
        return;
      }
      setGoals((prev) => prev.map((g) => (g.id === id ? { ...g, status } : g)));
    });
  }

  function handleDelete(id: string) {
    startTransition(async () => {
      const result = await deleteGoal(id);
      if (result.error) {
        setError(result.error);
        return;
      }
      setGoals((prev) => prev.filter((g) => g.id !== id));
    });
  }

  const active = goals.filter((g) => g.status === "active");
  const inactive = goals.filter((g) => g.status !== "active");

  return (
    <div className="flex flex-col gap-4">
      {error && <p className="text-[11px] text-red-400">{error}</p>}

      {active.length === 0 && !showForm && (
        <div className="text-sm text-muted">No active goals yet.</div>
      )}

      <div className="flex flex-col gap-2">
        {active.map((g) => (
          <GoalCard key={g.id} goal={g} onStatus={handleStatus} onDelete={handleDelete} />
        ))}
      </div>

      {showForm ? (
        <div className="card p-4 flex flex-col gap-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Goal title, e.g. sub-20 5K"
            className="w-full rounded-lg border border-border bg-white/[0.03] px-3 py-2 text-sm text-white placeholder:text-white/30"
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Notes (optional)"
            rows={2}
            className="w-full resize-none rounded-lg border border-border bg-white/[0.03] px-3 py-2 text-sm text-white placeholder:text-white/30"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={metric}
              onChange={(e) => setMetric(e.target.value as GoalMetric | "")}
              className="w-full rounded-lg border border-border bg-white/[0.03] px-3 py-2 text-sm text-white"
            >
              <option value="">No metric</option>
              {GOAL_METRICS.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="w-full rounded-lg border border-border bg-white/[0.03] px-3 py-2 text-sm text-white"
            />
          </div>
          {metric && (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
                placeholder="Target value"
                className="w-full rounded-lg border border-border bg-white/[0.03] px-3 py-2 text-sm text-white placeholder:text-white/30"
              />
              <input
                value={targetUnit}
                onChange={(e) => setTargetUnit(e.target.value)}
                placeholder="Unit, e.g. min, lb"
                className="w-full rounded-lg border border-border bg-white/[0.03] px-3 py-2 text-sm text-white placeholder:text-white/30"
              />
            </div>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleCreate}
              disabled={pending}
              className="flex-1 py-2.5 rounded-lg text-sm font-medium bg-accent text-black disabled:opacity-50"
            >
              {pending ? "Saving…" : "Save goal"}
            </button>
            <button
              type="button"
              onClick={() => { setShowForm(false); resetForm(); }}
              className="px-4 py-2.5 rounded-lg text-sm text-muted border border-border"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="w-full border border-border py-2.5 rounded-lg text-sm text-muted hover:text-white transition-colors"
        >
          Add goal
        </button>
      )}

      {inactive.length > 0 && (
        <div className="flex flex-col gap-2 mt-2">
          <div className="text-xs text-muted uppercase tracking-wider">Past goals</div>
          {inactive.map((g) => (
            <GoalCard key={g.id} goal={g} onStatus={handleStatus} onDelete={handleDelete} muted />
          ))}
        </div>
      )}
    </div>
  );
}

function GoalCard({
  goal,
  onStatus,
  onDelete,
  muted,
}: {
  goal: Goal;
  onStatus: (id: string, status: GoalStatus) => void;
  onDelete: (id: string) => void;
  muted?: boolean;
}) {
  return (
    <div className={`card p-4 flex flex-col gap-1 ${muted ? "opacity-60" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="font-medium text-sm">{goal.title}</div>
        <div className="flex gap-2 shrink-0">
          {goal.status === "active" && (
            <>
              <button
                type="button"
                onClick={() => onStatus(goal.id, "completed")}
                className="text-[11px] text-green-400"
              >
                Complete
              </button>
              <button
                type="button"
                onClick={() => onStatus(goal.id, "abandoned")}
                className="text-[11px] text-white/40"
              >
                Abandon
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onDelete(goal.id)}
            className="text-[11px] text-red-400"
          >
            Delete
          </button>
        </div>
      </div>
      {goal.description && <p className="text-xs text-muted">{goal.description}</p>}
      <div className="text-[11px] text-white/40 flex gap-2 flex-wrap">
        {goal.metric && goal.target_value != null && (
          <span>Target: {goal.target_value}{goal.target_unit ? ` ${goal.target_unit}` : ""}</span>
        )}
        {goal.target_date && <span>By {goal.target_date}</span>}
      </div>
    </div>
  );
}
