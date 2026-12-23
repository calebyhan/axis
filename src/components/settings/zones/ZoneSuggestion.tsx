"use client";

import { formatPaceSeconds } from "@/lib/pace-zones";

function formatConfidence(confidence: "medium" | "high"): string {
  return confidence === "high" ? "High confidence" : "Medium confidence";
}

type BoundaryChange = {
  label: string;
  current: string;
  suggested: string;
  delta: string;
};

export function formatBoundarySet(values: number[], formatValue: (value: number) => string): string {
  return values.map(formatValue).join(" / ");
}

export function boundaryChangeRows(
  current: number[],
  suggested: number[],
  formatValue: (value: number) => string,
  formatDelta: (currentValue: number, suggestedValue: number) => string
): BoundaryChange[] {
  return suggested.flatMap((suggestedValue, index) => {
    const currentValue = current[index];
    if (currentValue == null || currentValue === suggestedValue) return [];

    return [{
      label: `Z${index + 1}/Z${index + 2}`,
      current: formatValue(currentValue),
      suggested: formatValue(suggestedValue),
      delta: formatDelta(currentValue, suggestedValue),
    }];
  });
}

export function formatBpmDelta(currentValue: number, suggestedValue: number): string {
  const delta = suggestedValue - currentValue;
  return `${delta > 0 ? "+" : ""}${delta} bpm`;
}

export function formatPaceDelta(currentValue: number, suggestedValue: number): string {
  const delta = suggestedValue - currentValue;
  if (delta === 0) return "same";
  return `${formatPaceSeconds(Math.abs(delta))} ${delta < 0 ? "faster" : "slower"}`;
}

export function formatSampleCount(count: number, label: string): string {
  return `${count} ${label} sample${count === 1 ? "" : "s"}`;
}

export function formatPaceSampleSources(bestEffortSamples: number, streamSamples: number): string {
  const sources = [
    bestEffortSamples > 0 ? formatSampleCount(bestEffortSamples, "best-effort") : null,
    streamSamples > 0 ? formatSampleCount(streamSamples, "stream") : null,
  ].filter(Boolean);

  return sources.join(" and ") || "available pace samples";
}

export function ZoneSuggestionDetail({
  confidence,
  summary,
  currentLabel,
  suggestedLabel,
  basis,
  changes,
}: {
  confidence: "medium" | "high";
  summary: string;
  currentLabel: string;
  suggestedLabel: string;
  basis: string;
  changes: BoundaryChange[];
}) {
  return (
    <div className="space-y-2">
      <p>{formatConfidence(confidence)}. {summary}</p>
      <dl className="grid gap-1">
        <div className="grid gap-0.5">
          <dt className="text-xs font-medium text-faint">Current dividers</dt>
          <dd className="font-medium text-soft">{currentLabel}</dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="text-xs font-medium text-faint">Suggested dividers</dt>
          <dd className="font-medium text-soft">{suggestedLabel}</dd>
        </div>
      </dl>
      {changes.length > 0 && (
        <div className="grid gap-1">
          {changes.map((change) => (
            <div key={change.label} className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <span className="font-medium text-soft">{change.label}</span>
              <span>{change.current} to {change.suggested}</span>
              <span className="text-faint">({change.delta})</span>
            </div>
          ))}
        </div>
      )}
      <p className="text-muted">{basis}</p>
    </div>
  );
}

export function ZoneSuggestionBox({
  detail,
  disabled,
  onAccept,
  onIgnore,
}: {
  detail: React.ReactNode;
  disabled: boolean;
  onAccept: () => void;
  onIgnore: () => void;
}) {
  return (
    <div className="rounded-xl bg-accent-fill p-4">
      <div className="text-xs font-medium text-soft">Suggested update</div>
      <div className="mt-1 text-xs leading-relaxed text-muted">{detail}</div>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={onAccept}
          disabled={disabled}
          className="btn btn-primary btn-sm"
        >
          Accept
        </button>
        <button
          type="button"
          onClick={onIgnore}
          disabled={disabled}
          className="btn btn-sm"
        >
          Ignore
        </button>
      </div>
    </div>
  );
}
