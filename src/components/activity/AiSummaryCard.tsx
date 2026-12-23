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
    <div className="card flex flex-col gap-2 p-5">
      <div className="flex items-center justify-between gap-4">
        <h2 className="section-title">Summary</h2>
        {content && (
          <button
            type="button"
            aria-label="Regenerate summary"
            onClick={() => void handleGenerate(true)}
            disabled={pending}
            className="icon-btn shrink-0"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.75}
              className={`size-3.5 ${pending ? "animate-spin" : ""}`}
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
          <p className="selectable max-w-[68ch] whitespace-pre-line text-[0.9375rem] leading-relaxed text-soft">{content}</p>
          {generatedAt && (
            <p className="text-xs text-faint" suppressHydrationWarning>
              AI-generated {formatRelativeTime(generatedAt)}
            </p>
          )}
        </>
      ) : (
        <button
          type="button"
          onClick={() => void handleGenerate(false)}
          disabled={pending}
          className="btn w-full"
        >
          {pending ? "Generating…" : "Generate AI summary"}
        </button>
      )}

      {error && <p className="text-xs text-bad">{error}</p>}
    </div>
  );
}
