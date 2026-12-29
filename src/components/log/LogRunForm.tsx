"use client";

import { useState } from "react";
import { saveManualRun } from "@/app/(tabs)/log/actions";
import { updateManualRun } from "@/app/(tabs)/activity/actions";
import { DateTimeFields } from "@/components/ui/DateTimeFields";
import { DurationFields, durationSeconds } from "@/components/ui/DurationFields";
import { localTimeStr, parseLocalDateTime } from "@/lib/dates";
import { manualRunError, type ManualRun } from "@/lib/manual-run";
import { localDateStr } from "@/lib/planner";
import { withSaveErrors } from "@/lib/save-request";
import { distanceUnit, formatDistance } from "@/lib/units";
import type { Units } from "@/types";

const METERS_PER_UNIT: Record<Units, number> = { imperial: 1609.344, metric: 1000 };
const SUFFER_PER_EFFORT = 50;

interface FormFields {
  /** Null until changed, so a new run starts at the moment it is saved. */
  start: { date: string; time: string } | null;
  distance: string;
  duration: { hours: string; minutes: string };
  effort: number;
  notes: string;
}

function initialFields(run: ManualRun | undefined, units: Units): FormFields {
  if (!run) return { start: null, distance: "", duration: { hours: "0", minutes: "30" }, effort: 3, notes: "" };
  return {
    start: null,
    distance: formatDistance(run.distance / 1000, units),
    duration: { hours: String(Math.floor(run.duration / 3600)), minutes: String(Math.floor((run.duration % 3600) / 60)) },
    effort: Math.min(5, Math.max(1, Math.round(run.suffer_score / SUFFER_PER_EFFORT) + 1)),
    notes: run.notes ?? "",
  };
}

interface Props {
  onSave: () => void;
  units?: Units;
  /** Edits this run instead of adding one. */
  run?: ManualRun & { id: string };
}

export function LogRunForm({ onSave, units = "metric", run }: Props) {
  const [openedAt] = useState(() => new Date());
  const [initial] = useState(() => initialFields(run, units));
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const shownStart = run ? new Date(run.start_time) : openedAt;
  const start = form.start ?? { date: localDateStr(shownStart), time: localTimeStr(shownStart) };

  function setField<K extends keyof FormFields>(key: K, value: FormFields[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  /** Fields left alone keep the saved value, which can be more exact than what the form shows. */
  function enteredRun(): ManualRun {
    const seconds = durationSeconds(form.duration);
    const startTime = form.start ? parseLocalDateTime(form.start.date, form.start.time) : run ? shownStart : new Date();
    return {
      start_time: startTime?.toISOString() ?? "",
      duration: run && seconds === durationSeconds(initial.duration) ? run.duration : seconds,
      distance: run && form.distance === initial.distance ? run.distance : parseFloat(form.distance) * METERS_PER_UNIT[units],
      suffer_score: run && form.effort === initial.effort ? run.suffer_score : (form.effort - 1) * SUFFER_PER_EFFORT,
      notes: form.notes,
    };
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const entered = enteredRun();
    const invalid = manualRunError(entered);
    setError(invalid ?? "");
    if (invalid) return;

    setSaving(true);
    const result = await withSaveErrors(
      () => run
        ? updateManualRun(run.id, entered)
        : saveManualRun({ ...entered, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
      "Couldn't reach Axis. Check your connection and try again."
    );
    setSaving(false);
    if (result.error) setError(result.error);
    else onSave();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <DateTimeFields idPrefix="log-run" {...start} onChange={(value) => setField("start", value)} />

      <div>
        <label htmlFor="log-run-distance" className="block mb-1.5 text-[0.8125rem] text-muted">Distance ({distanceUnit(units)})</label>
        <input
          id="log-run-distance"
          type="number"
          inputMode="decimal"
          step="0.01"
          value={form.distance}
          onChange={(e) => setField("distance", e.target.value)}
          placeholder="5.0"
          className="field"
          required
        />
      </div>

      <DurationFields idPrefix="log-run" {...form.duration} onChange={(value) => setField("duration", value)} />

      <div>
        <div className="block mb-1.5 text-[0.8125rem] text-muted">Effort, 1 easy to 5 all out</div>
        <div className="flex gap-2" role="group" aria-label="Perceived effort">
          {[1, 2, 3, 4, 5].map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={form.effort === v}
              onClick={() => setField("effort", v)}
              className={`figure min-h-11 flex-1 rounded-xl text-lg transition-colors ${
                form.effort === v ? "bg-accent text-[var(--on-accent)]" : "bg-fill text-soft hover:bg-fill-strong"
              }`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label htmlFor="log-run-notes" className="block mb-1.5 text-[0.8125rem] text-muted">Notes (optional)</label>
        <textarea
          id="log-run-notes"
          value={form.notes}
          onChange={(e) => setField("notes", e.target.value)}
          rows={2}
          className="field resize-none"
          placeholder="Felt good, new route..."
        />
      </div>

      {error && <p role="alert" className="text-bad text-xs">{error}</p>}

      <button
        type="submit"
        disabled={saving}
        className="btn btn-primary w-full"
      >
        {saving ? "Saving…" : run ? "Save changes" : "Save run"}
      </button>
    </form>
  );
}
