"use client";

import type { Dispatch, SetStateAction } from "react";
import { useRouter } from "next/navigation";
import { saveProfile } from "@/app/(tabs)/settings/actions";
import { Section } from "@/components/settings/Section";
import type { SetSaveStatus } from "@/components/settings/save-status";
import { Segmented } from "@/components/ui/Segmented";
import { ACCENT_COLORS } from "@/lib/accent-colors";
import type { AccentColor, Units } from "@/types";

export interface DisplayPreferences {
  units: Units;
  accent: AccentColor;
}

export function PreferencesSettings({ preferences, setPreferences, saving, setSaveStatus }: {
  preferences: DisplayPreferences;
  setPreferences: Dispatch<SetStateAction<DisplayPreferences>>;
  saving: boolean;
  setSaveStatus: SetSaveStatus;
}) {
  const { refresh } = useRouter();
  const { units, accent } = preferences;

  async function persistProfile(next: { units?: Units; accent?: AccentColor }) {
    setSaveStatus({ saving: true, saved: false, error: null });

    const nextUnits = next.units ?? units;
    const nextAccent = next.accent ?? accent;
    const { error } = await saveProfile({ units: nextUnits, accent_color: nextAccent });

    if (error) {
      setSaveStatus({ saving: false, saved: false, error: "Failed to save settings. Please try again." });
      return false;
    }

    setSaveStatus({ saving: false, saved: true, error: null });
    setTimeout(() => setSaveStatus((prev) => ({ ...prev, saved: false })), 2000);
    refresh();
    document.documentElement.style.setProperty("--accent", ACCENT_COLORS.find((c) => c.value === nextAccent)?.hex ?? "#3B82F6");
    return true;
  }

  async function handleUnitsChange(nextUnits: Units) {
    if (nextUnits === units || saving) return;
    const previousUnits = units;
    setPreferences((prev) => ({ ...prev, units: nextUnits }));
    const ok = await persistProfile({ units: nextUnits });
    if (!ok) setPreferences((prev) => ({ ...prev, units: previousUnits }));
  }

  async function handleAccentChange(nextAccent: AccentColor) {
    if (nextAccent === accent || saving) return;
    const previousAccent = accent;
    setPreferences((prev) => ({ ...prev, accent: nextAccent }));
    document.documentElement.style.setProperty("--accent", ACCENT_COLORS.find((c) => c.value === nextAccent)?.hex ?? "#3B82F6");
    const ok = await persistProfile({ accent: nextAccent });
    if (!ok) {
      setPreferences((prev) => ({ ...prev, accent: previousAccent }));
      document.documentElement.style.setProperty("--accent", ACCENT_COLORS.find((c) => c.value === previousAccent)?.hex ?? "#3B82F6");
    }
  }

  return (
    <Section title="Preferences">
      <div className="card p-5 flex flex-col gap-5">
        <div className="flex flex-col gap-3">
          <div className="text-[0.9375rem] font-medium">Units</div>
          <Segmented
            ariaLabel="Units"
            options={[
              { value: "metric", label: "Metric" },
              { value: "imperial", label: "Imperial" },
            ]}
            value={units}
            onChange={(next) => void handleUnitsChange(next)}
            disabled={saving}
          />
        </div>

        <div className="-mx-5 h-px bg-line" />

        <div className="flex flex-col gap-3">
          <div className="text-[0.9375rem] font-medium">Accent color</div>
          <div className="flex flex-wrap gap-3" role="group" aria-label="Accent color">
            {ACCENT_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                aria-label={`${c.label} accent color`}
                aria-pressed={accent === c.value}
                onClick={() => void handleAccentChange(c.value)}
                disabled={saving}
                style={{ background: c.hex }}
                className={`h-10 w-10 rounded-full transition-shadow ${
                  accent === c.value ? "ring-2 ring-white ring-offset-[3px] ring-offset-[#151515]" : ""
                } disabled:opacity-50`}
                title={c.label}
              />
            ))}
          </div>
        </div>
      </div>
    </Section>
  );
}
