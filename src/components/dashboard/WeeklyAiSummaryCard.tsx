"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { generateWeeklySummary } from "@/lib/ai/actions";
import { formatRelativeTime } from "@/lib/format-relative-time";

interface Props {
  weekStart: string;
  initialContent: string | null;
  initialGeneratedAt: string | null;
}

export function WeeklyAiSummaryCard({ weekStart, initialContent, initialGeneratedAt }: Props) {
  const [content, setContent] = useState(initialContent);
  const [generatedAt, setGeneratedAt] = useState(initialGeneratedAt);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function handleGenerate(force: boolean) {
    setPending(true);
    setError(null);
    const result = await generateWeeklySummary(weekStart, force);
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
    <section className="card p-5" aria-labelledby="weekly-summary-title">
      <div className="flex min-h-9 items-center justify-between gap-4">
        <h2 id="weekly-summary-title" className="section-title">Weekly summary</h2>
        {content && (
          <button
            type="button"
            aria-label="Regenerate summary"
            onClick={() => void handleGenerate(true)}
            disabled={pending}
            className="icon-btn"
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
          <p className="selectable mt-2 max-w-[68ch] whitespace-pre-line text-[0.9375rem] leading-relaxed text-soft">{content}</p>
          {generatedAt && (
            <p className="mt-3 text-xs text-faint" suppressHydrationWarning>
              AI-generated {formatRelativeTime(generatedAt)}
            </p>
          )}
        </>
      ) : (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => void handleGenerate(false)}
            disabled={pending}
            className="btn w-full"
          >
            {pending ? "Generating…" : "Generate AI summary"}
          </button>
        </div>
      )}

      {error && <p className="mt-2 text-xs text-bad">{error}</p>}
    </section>
  );
}
