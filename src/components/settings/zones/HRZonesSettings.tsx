"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { saveProfile } from "@/app/(tabs)/settings/actions";
import { hrSegments, ZoneBoundaryBar } from "@/components/settings/zones/ZoneBoundaryBar";
import {
  boundaryChangeRows,
  formatBoundarySet,
  formatBpmDelta,
  formatSampleCount,
  ZoneSuggestionBox,
  ZoneSuggestionDetail,
} from "@/components/settings/zones/ZoneSuggestion";
import type { HRZonesResponse, HRZoneSuggestion } from "@/components/settings/zones/types";
import {
  DEFAULT_HR_ZONES,
  DEFAULT_MAX_HEART_RATE,
  hrBoundariesToZones,
  hrZonesToBoundaries,
  maxHeartRateToZones,
  normalizeHRZoneMethod,
  normalizeHRZones,
  normalizeMaxHeartRate,
  type HRZone,
  type HRZoneMethod,
  type HRZoneSource,
} from "@/lib/hr-zones";
import {
  clampAscendingBoundary,
  fallbackHRBoundaries,
  HR_ZONE_MIN_GAP,
  HR_ZONE_STEP,
  hrSliderDomain,
} from "@/lib/zone-boundaries";

function sourceDescription(source: HRZoneSource | null, stravaConnected: boolean, maxHeartRate: number): string {
  if (source === "custom" || source === "profile") return "Using your custom zones.";
  if (source === "max_hr") return `Using max-HR zones from ${maxHeartRate} bpm.`;
  if (source === "strava") return "Using Strava heart-rate zones.";
  if (source === "strava_cached") return "Using last synced Strava zones until Strava is available again.";
  if (stravaConnected) return `Using max-HR fallback zones from ${maxHeartRate} bpm because Strava zones are unavailable.`;
  return `Using max-HR fallback zones from ${maxHeartRate} bpm because Strava is not connected.`;
}

function stravaZoneWarning(response: HRZonesResponse | null, stravaConnected: boolean): string | null {
  if (!stravaConnected || !response?.stravaError) return null;
  if (response.source !== "default" && response.source !== "max_hr") return null;

  if (response.stravaError === "strava_auth_failed") {
    return "Reconnect Strava to refresh access. Using max-HR fallback zones.";
  }
  if (response.stravaError === "missing_profile_read_all_scope") {
    return "Reconnect Strava and approve profile access. Using max-HR fallback zones.";
  }
  if (response.stravaStatus === 402) {
    return "Strava denied zone access for this account. Using max-HR fallback zones.";
  }
  if (response.stravaError === "invalid_zone_shape") {
    return "Strava returned no usable heart-rate zones. Using max-HR fallback zones.";
  }
  return "Could not load Strava zones. Using max-HR fallback zones.";
}

export function HRZonesSettings({
  initialZones,
  initialMethod,
  initialMaxHeartRate,
  stravaConnected,
  suggestion,
  onSuggestionHandled,
}: {
  initialZones: HRZone[] | null | undefined;
  initialMethod: HRZoneMethod | null | undefined;
  initialMaxHeartRate: number | null | undefined;
  stravaConnected: boolean;
  suggestion: HRZoneSuggestion | null;
  onSuggestionHandled: () => void;
}) {
  const { refresh } = useRouter();
  const initialCustomZones = normalizeHRZones(initialZones);
  const resolvedInitialMethod = normalizeHRZoneMethod(initialMethod) ?? (initialCustomZones ? "custom" : stravaConnected ? "strava" : "max_hr");
  const initialMax = normalizeMaxHeartRate(initialMaxHeartRate) ?? DEFAULT_MAX_HEART_RATE;
  const initialMaxHrZones = maxHeartRateToZones(initialMax) ?? DEFAULT_HR_ZONES;
  const initialDisplayZones = resolvedInitialMethod === "custom" ? initialCustomZones ?? initialMaxHrZones : initialMaxHrZones;
  const [boundaries, setBoundaries] = useState<number[]>(() => hrZonesToBoundaries(initialDisplayZones) ?? fallbackHRBoundaries());
  const [customBoundaries, setCustomBoundaries] = useState<number[]>(() => hrZonesToBoundaries(initialCustomZones ?? initialMaxHrZones) ?? fallbackHRBoundaries());
  const [savedCustomBoundaries, setSavedCustomBoundaries] = useState<number[]>(() => hrZonesToBoundaries(initialCustomZones ?? initialMaxHrZones) ?? fallbackHRBoundaries());
  const [method, setMethod] = useState<HRZoneMethod>(resolvedInitialMethod);
  const [savedMethod, setSavedMethod] = useState<HRZoneMethod>(resolvedInitialMethod);
  const [source, setSource] = useState<HRZoneSource | null>(initialCustomZones && resolvedInitialMethod === "custom" ? "custom" : null);
  const [maxHeartRate, setMaxHeartRate] = useState(initialMax);
  const [maxHeartRateDraft, setMaxHeartRateDraft] = useState(String(initialMax));
  const [loading, setLoading] = useState(!(initialCustomZones && resolvedInitialMethod === "custom"));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const domain = hrSliderDomain(boundaries);
  const segments = hrSegments(boundaries);
  const customMode = method === "custom";
  const previewMaxHeartRate = normalizeMaxHeartRate(maxHeartRateDraft) ?? maxHeartRate;
  const hasUnsavedChanges =
    method !== savedMethod ||
    (method === "max_hr" && previewMaxHeartRate !== maxHeartRate) ||
    (method === "custom" && customBoundaries.some((boundary, index) => boundary !== savedCustomBoundaries[index]));

  async function loadZones(previewMethod?: HRZoneMethod, commitSavedMethod = previewMethod == null) {
    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams();
      if (previewMethod) params.set("method", previewMethod);
      if (!commitSavedMethod) params.set("preview", "1");
      const query = params.toString();
      const url = query ? `/api/strava/zones?${query}` : "/api/strava/zones";
      const response = await fetch(url, { cache: "no-store" });
      const body = await response.json().catch(() => null) as HRZonesResponse | null;
      if (!response.ok) throw new Error("Failed to load heart-rate zones.");

      const zones = normalizeHRZones(body?.hr) ?? DEFAULT_HR_ZONES;
      const nextMaxHeartRate = normalizeMaxHeartRate(body?.maxHeartRate) ?? DEFAULT_MAX_HEART_RATE;
      const nextMethod = body?.method ?? previewMethod ?? "max_hr";
      const nextBoundaries = hrZonesToBoundaries(zones) ?? fallbackHRBoundaries();
      setBoundaries(nextBoundaries);
      setMethod(nextMethod);
      if (commitSavedMethod) setSavedMethod(nextMethod);
      if (nextMethod === "custom") {
        setCustomBoundaries(nextBoundaries);
        if (commitSavedMethod) setSavedCustomBoundaries(nextBoundaries);
      }
      setSource(body?.source ?? "default");
      setMaxHeartRate(nextMaxHeartRate);
      setMaxHeartRateDraft(String(nextMaxHeartRate));
      setError(stravaZoneWarning(body, stravaConnected));
    } catch {
      setBoundaries(fallbackHRBoundaries());
      setSource("default");
      setError("Could not load Strava zones. Using fallback zones.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;

    async function loadInitialZones() {
      try {
        const response = await fetch("/api/strava/zones", { cache: "no-store" });
        const body = await response.json().catch(() => null) as HRZonesResponse | null;
        if (!active) return;
        if (!response.ok) throw new Error("Failed to load heart-rate zones.");

        const zones = normalizeHRZones(body?.hr) ?? DEFAULT_HR_ZONES;
        const nextMaxHeartRate = normalizeMaxHeartRate(body?.maxHeartRate) ?? DEFAULT_MAX_HEART_RATE;
        const nextMethod = body?.method ?? "max_hr";
        const nextBoundaries = hrZonesToBoundaries(zones) ?? fallbackHRBoundaries();
        setBoundaries(nextBoundaries);
        setMethod(nextMethod);
        setSavedMethod(nextMethod);
        if (nextMethod === "custom") {
          setCustomBoundaries(nextBoundaries);
          setSavedCustomBoundaries(nextBoundaries);
        }
        setSource(body?.source ?? "default");
        setMaxHeartRate(nextMaxHeartRate);
        setMaxHeartRateDraft(String(nextMaxHeartRate));
        setError(stravaZoneWarning(body, stravaConnected));
      } catch {
        if (!active) return;
        setBoundaries(fallbackHRBoundaries());
        setSource("default");
        setError("Could not load Strava zones. Using fallback zones.");
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadInitialZones();
    return () => {
      active = false;
    };
  }, [stravaConnected]);

  function updateBoundary(index: number, value: number) {
    if (!customMode) return;
    setBoundaries((current) => {
      const next = clampAscendingBoundary(current, index, value, hrSliderDomain(current), HR_ZONE_STEP, HR_ZONE_MIN_GAP);
      setCustomBoundaries(next);
      return next;
    });
    setMessage(null);
    setError(null);
  }

  function previewMethod(nextMethod: HRZoneMethod) {
    if (saving || loading) return;

    setMethod(nextMethod);
    setMessage(null);
    setError(null);

    if (nextMethod === "custom") {
      setBoundaries(customBoundaries);
      setSource("custom");
      return;
    }

    if (nextMethod === "max_hr") {
      const nextMaxHeartRate = normalizeMaxHeartRate(maxHeartRateDraft);
      if (!nextMaxHeartRate) {
        setError("Max heart rate must be between 100 and 240 bpm.");
        return;
      }
      const zones = maxHeartRateToZones(nextMaxHeartRate) ?? DEFAULT_HR_ZONES;
      setBoundaries(hrZonesToBoundaries(zones) ?? fallbackHRBoundaries());
      setSource("max_hr");
      return;
    }

    void loadZones("strava", false);
  }

  async function saveHeartRateSettings() {
    if (saving) return;

    const update: {
      hr_zone_method: HRZoneMethod;
      hr_zones?: HRZone[] | null;
      max_heart_rate?: number;
    } = { hr_zone_method: method };

    if (method === "custom") {
      const zones = hrBoundariesToZones(customBoundaries);
      if (!zones) {
        setError("Heart-rate dividers must stay in ascending order.");
        return;
      }
      update.hr_zones = zones;
    }

    if (method === "max_hr") {
      const nextMaxHeartRate = normalizeMaxHeartRate(maxHeartRateDraft);
      if (!nextMaxHeartRate) {
        setError("Max heart rate must be between 100 and 240 bpm.");
        return;
      }
      update.max_heart_rate = nextMaxHeartRate;
    }

    setSaving(true);
    setError(null);
    const result = await saveProfile(update);
    setSaving(false);

    if (result.error) {
      setError("Failed to save heart-rate settings. Please try again.");
      return;
    }

    setSavedMethod(method);
    if (method === "custom") {
      setSource("custom");
      setBoundaries(customBoundaries);
      setSavedCustomBoundaries(customBoundaries);
    } else if (method === "max_hr") {
      const nextMaxHeartRate = update.max_heart_rate ?? maxHeartRate;
      const zones = maxHeartRateToZones(nextMaxHeartRate) ?? DEFAULT_HR_ZONES;
      setMaxHeartRate(nextMaxHeartRate);
      setMaxHeartRateDraft(String(nextMaxHeartRate));
      setBoundaries(hrZonesToBoundaries(zones) ?? fallbackHRBoundaries());
      setSource("max_hr");
    } else {
      await loadZones("strava", true);
    }

    setMessage("Heart-rate settings saved.");
    setTimeout(() => setMessage(null), 2000);
    refresh();
  }

  async function acceptSuggestion() {
    if (saving || !suggestion) return;

    setSaving(true);
    setError(null);
    const result = await saveProfile({
      hr_zone_method: "max_hr",
      max_heart_rate: suggestion.maxHeartRate,
      ignored_hr_zone_suggestion_hash: null,
    });
    setSaving(false);

    if (result.error) {
      setError("Failed to save suggested heart-rate zones. Please try again.");
      return;
    }

    setMaxHeartRate(suggestion.maxHeartRate);
    setMaxHeartRateDraft(String(suggestion.maxHeartRate));
    setBoundaries(hrZonesToBoundaries(suggestion.zones) ?? fallbackHRBoundaries());
    setMethod("max_hr");
    setSource("max_hr");
    setMessage("Suggested max heart rate saved.");
    onSuggestionHandled();
    setTimeout(() => setMessage(null), 2000);
    refresh();
  }

  async function ignoreSuggestion() {
    if (saving || !suggestion) return;

    setSaving(true);
    setError(null);
    const result = await saveProfile({ ignored_hr_zone_suggestion_hash: suggestion.hash });
    setSaving(false);

    if (result.error) {
      setError("Failed to ignore heart-rate suggestion. Please try again.");
      return;
    }

    setMessage("Heart-rate suggestion ignored.");
    onSuggestionHandled();
    setTimeout(() => setMessage(null), 2000);
    refresh();
  }

  return (
    <div className="card p-5 flex flex-col gap-4">
      <div>
        <div className="text-[0.9375rem] font-medium">Heart-rate zones</div>
        <div className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted">
          {loading ? "Loading zones…" : sourceDescription(source, stravaConnected, previewMaxHeartRate)}
        </div>
      </div>

      <div>
        <div className="flex gap-0.5 rounded-xl bg-fill p-1" role="group" aria-label="Heart-rate zone method">
          {([
            ["strava", "Strava"],
            ["max_hr", "Max HR"],
            ["custom", "Custom"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => previewMethod(value)}
              disabled={loading || saving || (value === "strava" && !stravaConnected)}
              aria-pressed={method === value}
                className={`min-h-9 flex-1 rounded-[0.5rem] px-3 text-sm font-medium transition-colors disabled:opacity-45 ${
                  method === value ? "bg-fill-strong text-white" : "text-muted hover:text-white"
                }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {method === "max_hr" && (
        <label className="grid gap-1 text-xs text-muted">
          Max heart rate
          <input
            type="number"
            inputMode="numeric"
            min={100}
            max={240}
            value={maxHeartRateDraft}
            disabled={loading || saving}
            onChange={(event) => {
              const nextDraft = event.target.value.replace(/[^\d]/g, "");
              const zones = maxHeartRateToZones(nextDraft);
              setMaxHeartRateDraft(nextDraft);
              if (zones) {
                setBoundaries(hrZonesToBoundaries(zones) ?? fallbackHRBoundaries());
                setSource("max_hr");
              }
              setMessage(null);
              setError(null);
            }}
            className="field min-w-0"
          />
        </label>
      )}

      <ZoneBoundaryBar
        ariaLabel="Heart-rate zone boundaries"
        boundaries={boundaries}
        disabled={loading || saving || !customMode}
        startLabel={`${domain.min} bpm`}
        endLabel={`${domain.max} bpm`}
        segments={segments}
        summaryGridClassName="grid-cols-2 sm:grid-cols-5"
        valueToPercent={(value) => ((value - domain.min) / (domain.max - domain.min)) * 100}
        percentToValue={(percent) => domain.min + (percent / 100) * (domain.max - domain.min)}
        formatValue={(value) => `${Math.round(value)} bpm`}
        compactFormatValue={(value) => `${Math.round(value)}`}
        getAriaBounds={(index) => ({
          min: index === 0 ? domain.min + HR_ZONE_MIN_GAP : boundaries[index - 1] + HR_ZONE_MIN_GAP,
          max: index === boundaries.length - 1 ? domain.max - HR_ZONE_MIN_GAP : boundaries[index + 1] - HR_ZONE_MIN_GAP,
        })}
        onChange={updateBoundary}
      />

      {method === "max_hr" && suggestion && (
        <ZoneSuggestionBox
          detail={(() => {
            const suggestedBoundaries = hrZonesToBoundaries(suggestion.zones) ?? fallbackHRBoundaries();
            return (
              <ZoneSuggestionDetail
                confidence={suggestion.confidence}
                summary={suggestion.summary}
                currentLabel={formatBoundarySet(boundaries, (value) => `${Math.round(value)} bpm`)}
                suggestedLabel={formatBoundarySet(suggestedBoundaries, (value) => `${Math.round(value)} bpm`)}
                basis={`Observed max HR is ${suggestion.observedMaxHeartRate} bpm from ${formatSampleCount(suggestion.basis.sampleSize, "recent HR activity")}; this updates max HR from ${suggestion.previousMaxHeartRate} to ${suggestion.maxHeartRate} bpm.`}
                changes={boundaryChangeRows(
                  boundaries,
                  suggestedBoundaries,
                  (value) => `${Math.round(value)} bpm`,
                  formatBpmDelta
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
          onClick={() => void saveHeartRateSettings()}
          disabled={loading || saving}
          className="btn btn-primary btn-sm"
        >
          {saving ? "Saving…" : hasUnsavedChanges ? "Save changes" : "Save settings"}
        </button>
        {method === "strava" && (
          <button
            type="button"
            onClick={() => void loadZones("strava", false)}
            disabled={loading || saving || !stravaConnected}
            className="btn btn-sm"
          >
            Refresh Strava zones
          </button>
        )}
      </div>
    </div>
  );
}
