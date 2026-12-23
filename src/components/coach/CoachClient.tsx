"use client";

import { useState, useTransition, type Dispatch, type SetStateAction } from "react";
import Link from "next/link";
import { dateKeyToLocalDate } from "@/lib/time-zone";
import { Segmented } from "@/components/ui/Segmented";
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
      <div className="card flex flex-col items-start gap-1 p-5">
        <h2 className="section-title">Add a Gemini key to start</h2>
        <p className="text-sm leading-relaxed text-muted">
          The coach runs on your own free Gemini API key, the same one AI summaries use.
        </p>
        <Link href="/settings" className="btn btn-primary mt-4">
          Add key in Settings
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Segmented
        ariaLabel="Coach sections"
        options={[
          { value: "chat", label: "Chat" },
          { value: "goals", label: "Goals" },
        ]}
        value={tab}
        onChange={setTab}
        className="sm:max-w-xs"
      />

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
    <div className="flex flex-col gap-4 lg:flex-row lg:gap-6">
      <div className="flex shrink-0 flex-row gap-2 overflow-x-auto lg:w-56 lg:flex-col lg:overflow-visible">
        <button type="button" onClick={handleNewConversation} disabled={pending} className="btn btn-sm shrink-0">
          New chat
        </button>
        {conversations.map((c) => {
          const isActive = activeId === c.id;
          return (
            <div key={c.id} className={`flex shrink-0 items-center rounded-[0.625rem] ${isActive ? "bg-fill-strong" : ""}`}>
              <button
                type="button"
                onClick={() => void loadConversation(c.id)}
                aria-current={isActive ? "true" : undefined}
                className={`max-w-[12rem] flex-1 truncate px-3 py-2 text-left text-[0.8125rem] font-medium transition-colors ${
                  isActive ? "text-white" : "text-muted hover:text-white"
                }`}
              >
                {c.title || "New chat"}
              </button>
              {isActive && (
                <button
                  type="button"
                  aria-label={`Delete ${c.title || "new chat"}`}
                  onClick={() => handleDeleteConversation(c.id)}
                  disabled={pending}
                  className="flex size-9 shrink-0 items-center justify-center text-muted hover:text-bad"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="size-3.5">
                    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                  </svg>
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex h-[calc(100dvh-var(--nav-h)-var(--top-h)-12rem)] min-h-[22rem] min-w-0 flex-col gap-3 lg:flex-1">
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto" aria-live="polite">
          {loadingMessages ? (
            <div className="text-sm text-muted">Loading…</div>
          ) : messages.length === 0 ? (
            <div className="m-auto max-w-xs text-center text-[0.9375rem] leading-relaxed text-muted">
              Ask about your training, how the week is going, or what to change to reach a goal.
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`selectable whitespace-pre-line text-[0.9375rem] leading-relaxed ${
                  m.role === "user"
                    ? "max-w-[85%] self-end rounded-2xl rounded-br-md bg-accent px-4 py-2.5 text-[var(--on-accent)]"
                    : "max-w-[68ch] self-start py-1 text-soft"
                }`}
              >
                {m.content || "Thinking…"}
              </div>
            ))
          )}
        </div>

        {goalNotice && <p className="text-sm text-good">{goalNotice}</p>}
        {error && <p className="text-sm text-bad">{error}</p>}

        <div className="flex items-end gap-2">
          <textarea
            aria-label="Message to coach"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Ask your coach"
            rows={1}
            className="field flex-1 resize-none"
          />
          <button type="button" onClick={handleSend} disabled={pending || !draft.trim()} className="btn btn-primary shrink-0">
            Send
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
      {error && <p className="text-xs text-bad">{error}</p>}

      {active.length === 0 && !showForm && (
        <div className="text-sm text-muted">No active goals yet.</div>
      )}

      <div className="flex flex-col gap-2">
        {active.map((g) => (
          <GoalCard key={g.id} goal={g} onStatus={handleStatus} onDelete={handleDelete} />
        ))}
      </div>

      {showForm ? (
        <div className="card flex flex-col gap-3 p-5">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Goal title, e.g. sub-20 5K"
            className="field"
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Notes (optional)"
            rows={2}
            className="field resize-none"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={metric}
              onChange={(e) => setMetric(e.target.value as GoalMetric | "")}
              className="field"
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
              className="field"
            />
          </div>
          {metric && (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
                placeholder="Target value"
                className="field"
              />
              <input
                value={targetUnit}
                onChange={(e) => setTargetUnit(e.target.value)}
                placeholder="Unit, e.g. min, lb"
                className="field"
              />
            </div>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleCreate}
              disabled={pending}
              className="btn btn-primary flex-1"
            >
              {pending ? "Saving…" : "Save goal"}
            </button>
            <button
              type="button"
              onClick={() => { setShowForm(false); resetForm(); }}
              className="btn"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="btn w-full"
        >
          Add goal
        </button>
      )}

      {inactive.length > 0 && (
        <div className="flex flex-col gap-2 mt-2">
          <h2 className="section-title px-1">Past goals</h2>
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
    <div className={`card flex flex-col gap-1 p-5 ${muted ? "opacity-60" : ""}`}>
      <h3 className="section-title">{goal.title}</h3>
      {goal.description && <p className="text-sm text-muted">{goal.description}</p>}
      <div className="flex flex-wrap gap-x-4 text-sm text-muted">
        {goal.metric && goal.target_value != null && (
          <span>Target: {goal.target_value}{goal.target_unit ? ` ${goal.target_unit}` : ""}</span>
        )}
        {goal.target_date && <span>By {formatGoalDate(goal.target_date)}</span>}
      </div>
      <div className="mt-3 flex gap-2">
        {goal.status === "active" && (
          <>
            <button type="button" onClick={() => onStatus(goal.id, "completed")} className="btn btn-sm">Mark done</button>
            <button type="button" onClick={() => onStatus(goal.id, "abandoned")} className="btn btn-sm">Abandon</button>
          </>
        )}
        <button type="button" onClick={() => onDelete(goal.id)} className="btn btn-sm btn-danger ml-auto">Delete</button>
      </div>
    </div>
  );
}

function formatGoalDate(dateKey: string): string {
  return dateKeyToLocalDate(dateKey).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
