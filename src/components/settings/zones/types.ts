import type { HRZone, HRZoneMethod, HRZoneSource } from "@/lib/hr-zones";
import type { PaceZone, PaceZoneSource } from "@/lib/pace-zones";

export type HRZonesResponse = {
  hr?: HRZone[] | null;
  source?: HRZoneSource;
  method?: HRZoneMethod;
  maxHeartRate?: number | null;
  pace?: PaceZone[] | null;
  paceSource?: PaceZoneSource;
  stravaSyncedAt?: string | null;
  stravaHash?: string | null;
  stravaError?: string | null;
  stravaStatus?: number;
  stravaDetail?: string | null;
  stravaSkipped?: "profile_override";
};

export type HRZoneSuggestion = {
  kind: "max_hr";
  zones: HRZone[];
  hash: string;
  maxHeartRate: number;
  previousMaxHeartRate: number;
  observedMaxHeartRate: number;
  confidence: "medium" | "high";
  summary: string;
  basis: {
    type: "max_hr";
    observedMaxHeartRate: number;
    previousMaxHeartRate: number;
    sampleSize: number;
  };
};

export type PaceZoneSuggestion = {
  kind: "pace";
  zones: PaceZone[];
  hash: string;
  confidence: "medium" | "high";
  summary: string;
  basis: {
    type: "threshold_pace";
    thresholdPaceSecondsPerKm: number;
    bestEffortSamples: number;
    streamSamples: number;
  };
};

export type ZoneSuggestionsResponse = {
  hr?: HRZoneSuggestion | null;
  pace?: PaceZoneSuggestion | null;
  generatedAt?: string;
};
