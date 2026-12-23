"use client";

import { useState } from "react";
import { z } from "zod";
import { saveManualRun } from "@/app/(tabs)/log/actions";
import { withSaveErrors } from "@/lib/save-request";
import { distanceUnit } from "@/lib/units";
import type { Units } from "@/types";

const schema = z.object({
  distance: z.number("Enter a distance").positive("Distance must be positive"),
  hours: z.number().min(0),
  minutes: z.number().min(0).max(59),
  effort: z.number().min(1).max(5),
  notes: z.string().optional(),
});

interface FormFields {
  distance: string;
  hours: string;
  minutes: string;
  effort: number;
  notes: string;
}

export function LogRunForm({ onSave, units = "metric" }: { onSave: () => void; units?: Units }) {
  const [form, setForm] = useState<FormFields>({ distance: "", hours: "0", minutes: "30", effort: 3, notes: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function setField<K extends keyof FormFields>(key: K, value: FormFields[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const parsed = schema.safeParse({
      distance: parseFloat(form.distance),
      hours: parseInt(form.hours) || 0,
      minutes: parseInt(form.minutes) || 0,
      effort: form.effort,
      notes: form.notes,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }

    setSaving(true);
    const startedAt = new Date();
    const durationSecs = parsed.data.hours * 3600 + parsed.data.minutes * 60;
    const distanceM = units === "imperial" ? parsed.data.distance * 1609.344 : parsed.data.distance * 1000;

    const result = await withSaveErrors(() => saveManualRun({
      start_time: startedAt.toISOString(),
      duration: durationSecs,
      distance: distanceM,
      suffer_score: (parsed.data.effort - 1) * 50,
      notes: parsed.data.notes ?? null,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }), "Couldn't reach Axis. Check your connection and try again.");

    setSaving(false);
    if (result.error) setError(result.error);
    else onSave();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div>
        <label htmlFor="log-run-distance" className="block mb-1.5 text-[0.8125rem] text-muted">Distance ({distanceUnit(units)})</label>
        <input
          id="log-run-distance"
          type="number"
          step="0.01"
          value={form.distance}
          onChange={(e) => setField("distance", e.target.value)}
          placeholder="5.0"
          className="field"
          required
        />
      </div>

      <div>
        <div className="block mb-1.5 text-[0.8125rem] text-muted">Duration</div>
        <div className="flex gap-2">
          <label htmlFor="log-run-hours" className="sr-only">Hours</label>
          <input
            type="number"
            min="0"
            id="log-run-hours"
            value={form.hours}
            onChange={(e) => setField("hours", e.target.value)}
            placeholder="0"
            className="field flex-1 text-center"
          />
          <span className="text-muted self-center">h</span>
          <label htmlFor="log-run-minutes" className="sr-only">Minutes</label>
          <input
            type="number"
            min="0"
            max="59"
            id="log-run-minutes"
            value={form.minutes}
            onChange={(e) => setField("minutes", e.target.value)}
            placeholder="30"
            className="field flex-1 text-center"
          />
          <span className="text-muted self-center">m</span>
        </div>
      </div>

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

      {error && <p className="text-bad text-xs">{error}</p>}

      <button
        type="submit"
        disabled={saving}
        className="btn btn-primary w-full"
      >
        {saving ? "Saving…" : "Save run"}
      </button>
    </form>
  );
}
