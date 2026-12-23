"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { clearGeminiApiKey, saveGeminiApiKey } from "@/app/(tabs)/settings/actions";
import { Section } from "@/components/settings/Section";
import type { GeminiUsageSummary } from "@/lib/gemini/usage";

function UsageStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted">{label}</div>
      <div className="figure mt-0.5 text-lg">{value}</div>
    </div>
  );
}

export function AiSettings({ keySet, usage }: {
  keySet: boolean;
  usage: GeminiUsageSummary | null;
}) {
  const { refresh } = useRouter();
  const [geminiKeyDraft, setGeminiKeyDraft] = useState("");
  const [geminiKeyStatus, setGeminiKeyStatus] = useState<{ saving: boolean; error: string | null }>({ saving: false, error: null });

  async function handleSaveGeminiKey() {
    if (!geminiKeyDraft.trim() || geminiKeyStatus.saving) return;
    setGeminiKeyStatus({ saving: true, error: null });
    const { error } = await saveGeminiApiKey(geminiKeyDraft.trim());
    if (error) {
      setGeminiKeyStatus({ saving: false, error });
      return;
    }
    setGeminiKeyDraft("");
    setGeminiKeyStatus({ saving: false, error: null });
    refresh();
  }

  async function handleClearGeminiKey() {
    if (geminiKeyStatus.saving) return;
    setGeminiKeyStatus({ saving: true, error: null });
    const { error } = await clearGeminiApiKey();
    setGeminiKeyStatus({ saving: false, error });
    if (!error) refresh();
  }

  return (
    <Section title="AI summaries">
      <div className="card p-5 flex flex-col gap-3">
        <div>
          <div className="text-[0.9375rem] font-medium">
            {keySet ? "Connected" : "Not connected"}
          </div>
          <div className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted">
            {keySet
              ? "Used for your summaries and coach. Your training data is sent to Google's Gemini to write them."
              : "Add a free Gemini API key for summaries and a coach. Your training data is then sent to Google's Gemini to write them."}
          </div>
        </div>
        {keySet && usage && (
          <div className="grid grid-cols-3 gap-2">
            <UsageStat
              label="Per minute"
              value={`${usage.requestsLastMinute}/${usage.limits.requestsPerMinute}`}
            />
            <UsageStat
              label="Tokens/min"
              value={`${Math.round(usage.tokensLastMinute / 1000)}k/${Math.round(usage.limits.tokensPerMinute / 1000)}k`}
            />
            <UsageStat
              label="Per day"
              value={`${usage.requestsToday}/${usage.limits.requestsPerDay}`}
            />
          </div>
        )}
        {keySet ? (
          <button
            type="button"
            onClick={handleClearGeminiKey}
            disabled={geminiKeyStatus.saving}
            className="btn btn-danger w-full"
          >
            {geminiKeyStatus.saving ? "Removing…" : "Remove key"}
          </button>
        ) : (
          <div className="flex flex-col gap-2">
            <input
              type="password"
              value={geminiKeyDraft}
              onChange={(e) => setGeminiKeyDraft(e.target.value)}
              placeholder="Gemini API key"
              autoComplete="off"
              className="field"
            />
            <button
              type="button"
              onClick={handleSaveGeminiKey}
              disabled={geminiKeyStatus.saving || !geminiKeyDraft.trim()}
              className="btn w-full"
            >
              {geminiKeyStatus.saving ? "Saving…" : "Save key"}
            </button>
          </div>
        )}
        {geminiKeyStatus.error && (
          <div className="text-xs text-bad">{geminiKeyStatus.error}</div>
        )}
        <Link
          href="https://aistudio.google.com/apikey"
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-muted underline underline-offset-2 hover:text-white"
        >
          Get a free Gemini API key
        </Link>
      </div>
    </Section>
  );
}
