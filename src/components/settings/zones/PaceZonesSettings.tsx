"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { saveProfile } from "@/app/(tabs)/settings/actions";
import { paceSegments, ZoneBoundaryBar } from "@/components/settings/zones/ZoneBoundaryBar";
import {
  boundaryChangeRows,
  formatBoundarySet,
  formatPaceDelta,
  formatPaceSampleSources,
  ZoneSuggestionBox,
  ZoneSuggestionDetail,
} from "@/components/settings/zones/ZoneSuggestion";
import type { HRZonesResponse, PaceZoneSuggestion } from "@/components/settings/zones/types";
import {
  DEFAULT_PACE_ZONES,
  formatPaceSeconds,
  normalizePaceZones,
  paceSecondsPerKmToUnitSeconds,
  type PaceZone,
} from "@/lib/pace-zones";
import {
  clampDescendingBoundary,
  fallbackPaceBoundaries,
  PACE_ZONE_MIN_GAP,
  PACE_ZONE_STEP,
  paceSliderDomain,
  paceUnitBoundariesFromZones,
  paceZonesFromUnitBoundaries,
} from "@/lib/zone-boundaries";
import type { Units } from "@/types";

type PaceZoneMode = "custom" | "default";

function paceSourceDescription(mode: PaceZoneMode): string {
  if (mode === "custom") return "Using custom pace zones.";
  return "Using default pace zones.";
}

export function PaceZonesSettings({
  initialZones,
  units,
  suggestion,
  onSuggestionHandled,
}: {
  initialZones: PaceZone[] | null | undefined;
  units: Units;
  suggestion: PaceZoneSuggestion | null;
  onSuggestionHandled: () => void;
}) {
  const { refresh } = useRouter();
  const initialCustomZones = normalizePaceZones(initialZones);
  const initialMode: PaceZoneMode = initialCustomZones ? "custom" : "default";
  const [boundaries, setBoundaries] = useState<number[]>(() => paceUnitBoundariesFromZones(initialCustomZones ?? DEFAULT_PACE_ZONES, units));
  const [customBoundaries, setCustomBoundaries] = useState<number[]>(() => paceUnitBoundariesFromZones(initialCustomZones ?? DEFAULT_PACE_ZONES, units));
  const [savedCustomBoundaries, setSavedCustomBoundaries] = useState<number[]>(() => paceUnitBoundariesFromZones(initialCustomZones ?? DEFAULT_PACE_ZONES, units));
  const [mode, setMode] = useState<PaceZoneMode>(initialMode);
  const [savedMode, setSavedMode] = useState<PaceZoneMode>(initialMode);
  const [loading, setLoading] = useState(!initialCustomZones);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const paceUnit = units === "imperial" ? "min/mi" : "min/km";
  const domain = paceSliderDomain(boundaries, units);
  const segments = paceSegments(boundaries, paceUnit);
  const customMode = mode === "custom";
  const hasUnsavedChanges =
    mode !== savedMode ||
    (customMode && customBoundaries.some((boundary, index) => boundary !== savedCustomBoundaries[index]));

  useEffect(() => {
    let active = true;

    async function loadInitialZones() {
      try {
        const response = await fetch("/api/strava/zones", { cache: "no-store" });
        const body = await response.json().catch(() => null) as HRZonesResponse | null;
        if (!active) return;
        if (!response.ok) throw new Error("Failed to load pace zones.");

        const zones = normalizePaceZones(body?.pace) ?? DEFAULT_PACE_ZONES;
        const nextMode: PaceZoneMode = body?.paceSource === "profile" ? "custom" : "default";
        const nextBoundaries = paceUnitBoundariesFromZones(zones, units);
        setBoundaries(nextBoundaries);
        setMode(nextMode);
        setSavedMode(nextMode);
        setCustomBoundaries(nextBoundaries);
        setSavedCustomBoundaries(nextBoundaries);
      } catch {
        if (!active) return;
        const fallbackBoundaries = fallbackPaceBoundaries(units);
        setBoundaries(fallbackBoundaries);
        setCustomBoundaries(fallbackBoundaries);
        setSavedCustomBoundaries(fallbackBoundaries);
        setError("Could not load pace zones. Using fallback zones.");
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadInitialZones();
    return () => {
      active = false;
    };
  }, [units]);

  function updateBoundary(index: number, value: number) {
    if (!customMode) return;
    setBoundaries((current) => {
      const next = clampDescendingBoundary(current, index, value, paceSliderDomain(current, units), PACE_ZONE_STEP, PACE_ZONE_MIN_GAP);
      setCustomBoundaries(next);
      return next;
    });
    setMessage(null);
    setError(null);
  }

  function previewMode(nextMode: PaceZoneMode) {
    if (saving || loading) return;
    setMode(nextMode);
    setMessage(null);
    setError(null);

    if (nextMode === "custom") {
      setBoundaries(customBoundaries);
    } else {
      setBoundaries(fallbackPaceBoundaries(units));
    }
  }

  async function savePaceSettings() {
    if (saving) return;
    let zones: PaceZone[] | null = null;

    if (customMode) {
      zones = paceZonesFromUnitBoundaries(customBoundaries, units);
      if (!zones) {
        setError("Pace dividers must stay ordered from slower Zone 1 to faster Zone 6.");
        return;
      }
    }

    setSaving(true);
    setError(null);
    const result = await saveProfile({ pace_zones: customMode ? zones : null });
    setSaving(false);

    if (result.error) {
      setError("Failed to save pace settings. Please try again.");
      return;
    }

    setSavedMode(mode);
    if (customMode && zones) {
      const nextBoundaries = paceUnitBoundariesFromZones(zones, units);
      setBoundaries(nextBoundaries);
      setCustomBoundaries(nextBoundaries);
      setSavedCustomBoundaries(nextBoundaries);
    } else {
      setBoundaries(fallbackPaceBoundaries(units));
    }

    setMessage("Pace settings saved.");
    setTimeout(() => setMessage(null), 2000);
    refresh();
  }

  async function acceptSuggestion() {
    if (saving || !suggestion) return;

    setSaving(true);
    setError(null);
    const result = await saveProfile({
      pace_zones: suggestion.zones,
      ignored_pace_zone_suggestion_hash: null,
    });
    setSaving(false);

    if (result.error) {
      setError("Failed to save suggested pace zones. Please try again.");
      return;
    }

    const nextBoundaries = paceUnitBoundariesFromZones(suggestion.zones, units);
    setBoundaries(nextBoundaries);
    setCustomBoundaries(nextBoundaries);
    setSavedCustomBoundaries(nextBoundaries);
    setMode("custom");
    setSavedMode("custom");
    setMessage("Suggested pace zones saved.");
    onSuggestionHandled();
    setTimeout(() => setMessage(null), 2000);
    refresh();
  }

  async function ignoreSuggestion() {
    if (saving || !suggestion) return;

    setSaving(true);
    setError(null);
    const result = await saveProfile({ ignored_pace_zone_suggestion_hash: suggestion.hash });
    setSaving(false);

    if (result.error) {
      setError("Failed to ignore pace suggestion. Please try again.");
      return;
    }

    setMessage("Pace suggestion ignored.");
    onSuggestionHandled();
    setTimeout(() => setMessage(null), 2000);
    refresh();
  }

  return (
    <div className="card p-5 flex flex-col gap-4">
      <div>
        <div className="text-[0.9375rem] font-medium">Pace zones</div>
        <div className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted">
          {loading ? "Loading zones…" : `${paceSourceDescription(mode)} Values are shown as ${paceUnit}.`}
        </div>
      </div>

      <div>
        <div className="flex gap-0.5 rounded-xl bg-fill p-1" role="group" aria-label="Pace zone mode">
          {([
            ["default", "Default"],
            ["custom", "Custom"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => previewMode(value)}
              disabled={loading || saving}
              aria-pressed={mode === value}
                className={`min-h-9 flex-1 rounded-[0.5rem] px-3 text-sm font-medium transition-colors disabled:opacity-45 ${
                  mode === value ? "bg-fill-strong text-white" : "text-muted hover:text-white"
                }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <ZoneBoundaryBar
        ariaLabel="Pace zone boundaries"
        boundaries={boundaries}
        disabled={loading || saving || !customMode}
        startLabel={`Slow ${formatPaceSeconds(domain.slow)}`}
        endLabel={`Fast ${formatPaceSeconds(domain.fast)}`}
        segments={segments}
        summaryGridClassName="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6"
        valueToPercent={(value) => ((domain.slow - value) / (domain.slow - domain.fast)) * 100}
        percentToValue={(percent) => domain.slow - (percent / 100) * (domain.slow - domain.fast)}
        formatValue={(value) => `${formatPaceSeconds(value)} ${paceUnit}`}
        compactFormatValue={(value) => formatPaceSeconds(value)}
        getAriaBounds={(index) => ({
          min: index === boundaries.length - 1 ? domain.fast + PACE_ZONE_MIN_GAP : boundaries[index + 1] + PACE_ZONE_MIN_GAP,
          max: index === 0 ? domain.slow - PACE_ZONE_MIN_GAP : boundaries[index - 1] - PACE_ZONE_MIN_GAP,
        })}
        onChange={updateBoundary}
      />

      {suggestion && (
        <ZoneSuggestionBox
          detail={(() => {
            const suggestedBoundaries = paceUnitBoundariesFromZones(suggestion.zones, units);
            return (
              <ZoneSuggestionDetail
                confidence={suggestion.confidence}
                summary={suggestion.summary}
                currentLabel={`${formatBoundarySet(boundaries, formatPaceSeconds)} ${paceUnit}`}
                suggestedLabel={`${formatBoundarySet(suggestedBoundaries, formatPaceSeconds)} ${paceUnit}`}
                basis={`Threshold pace is estimated at ${formatPaceSeconds(paceSecondsPerKmToUnitSeconds(suggestion.basis.thresholdPaceSecondsPerKm, units))} ${paceUnit} from ${formatPaceSampleSources(suggestion.basis.bestEffortSamples, suggestion.basis.streamSamples)}.`}
                changes={boundaryChangeRows(
                  boundaries,
                  suggestedBoundaries,
                  formatPaceSeconds,
                  formatPaceDelta
                )}
              />
            );
          })()}
          disabled={loading || saving}
          onAccept={() => void acceptSuggestion()}
          onIgnore={() => void ignoreSuggestion()}
        />
      )}

      {(message || error) && (
        <div className={`text-xs ${error ? "text-bad" : "text-good"}`}>
          {error ?? message}
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={() => void savePaceSettings()}
          disabled={loading || saving}
          className="btn btn-primary btn-sm"
        >
          {saving ? "Saving…" : hasUnsavedChanges ? "Save changes" : "Save settings"}
        </button>
      </div>
    </div>
  );
}
