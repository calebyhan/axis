"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { generateRunSummary, generateWorkoutSummary } from "@/lib/ai/actions";
import { formatRelativeTime } from "@/lib/format-relative-time";

interface Props {
  activityId: string;
  kind: "run" | "workout";
  initialContent: string | null;
  initialGeneratedAt: string | null;
}

export function AiSummaryCard({ activityId, kind, initialContent, initialGeneratedAt }: Props) {
  const [content, setContent] = useState(initialContent);
  const [generatedAt, setGeneratedAt] = useState(initialGeneratedAt);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function handleGenerate(force: boolean) {
    setPending(true);
    setError(null);
    const generate = kind === "run" ? generateRunSummary : generateWorkoutSummary;
    const result = await generate(activityId, force);
    setPending(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setContent(result.content);
    setGeneratedAt(result.generatedAt);
    router.refresh();
  }

  return (
    <div className="card p-4 flex flex-col gap-2">
      <div className="flex items-start justify-between gap-4">
        <div className="text-xs text-muted uppercase tracking-wider">AI Summary</div>
        {content && (
          <button
            type="button"
            aria-label="Regenerate summary"
            onClick={() => void handleGenerate(true)}
            disabled={pending}
            className="shrink-0 size-7 flex items-center justify-center rounded-full border border-white/10 text-white/55 hover:text-white hover:border-white/20 transition-colors disabled:opacity-40"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.75}
              className={`size-3 ${pending ? "animate-spin" : ""}`}
            >
              <path d="M1 4v6h6" />
              <path d="M23 20v-6h-6" />
              <path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10M23 14l-4.64 4.36A9 9 0 0 1 3.51 15" />
            </svg>
          </button>
        )}
      </div>

      {content ? (
        <>
          <p className="text-sm text-muted whitespace-pre-line">{content}</p>
          {generatedAt && (
            <p className="text-[11px] text-white/35" suppressHydrationWarning>
              Last generated {formatRelativeTime(generatedAt)}
            </p>
          )}
        </>
      ) : (
        <button
          type="button"
          onClick={() => void handleGenerate(false)}
          disabled={pending}
          className="w-full border border-border py-2.5 rounded-lg text-sm text-muted hover:text-white transition-colors disabled:opacity-50"
        >
          {pending ? "Generating…" : "Generate AI summary"}
        </button>
      )}

      {error && <p className="text-[11px] text-red-400">{error}</p>}
    </div>
  );
}
