import { DEFAULT_HR_ZONES, hrZonesToBoundaries } from "@/lib/hr-zones";
import {
  DEFAULT_PACE_ZONES,
  paceBoundariesToZones,
  paceSecondsPerKmToUnitSeconds,
  paceUnitSecondsToSecondsPerKm,
  paceZonesToBoundaries,
  type PaceZone,
} from "@/lib/pace-zones";
import type { Units } from "@/types";

export const HR_ZONE_STEP = 1;
export const HR_ZONE_MIN_GAP = 1;
export const PACE_ZONE_STEP = 5;
export const PACE_ZONE_MIN_GAP = 5;

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundToStep(value: number, step: number): number {
  return Math.round(value / step) * step;
}

function roundDownToStep(value: number, step: number): number {
  return Math.floor(value / step) * step;
}

function roundUpToStep(value: number, step: number): number {
  return Math.ceil(value / step) * step;
}

export function fallbackHRBoundaries(): number[] {
  return hrZonesToBoundaries(DEFAULT_HR_ZONES) ?? [114, 133, 152, 171];
}

export function fallbackPaceBoundaries(units: Units): number[] {
  return paceUnitBoundariesFromZones(DEFAULT_PACE_ZONES, units);
}

export function hrSliderDomain(boundaries: number[]): { min: number; max: number } {
  const first = boundaries[0] ?? 100;
  const last = boundaries[boundaries.length - 1] ?? 180;

  return {
    min: Math.max(0, Math.min(60, roundDownToStep(first - 20, 10))),
    max: Math.max(220, roundUpToStep(last + 20, 10)),
  };
}

export function paceSliderDomain(boundaries: number[], units: Units): { fast: number; slow: number } {
  const slowestBoundary = boundaries[0] ?? 10 * 60;
  const fastestBoundary = boundaries[boundaries.length - 1] ?? 5 * 60;
  const defaultSlow = units === "imperial" ? 20 * 60 : 12 * 60;
  const defaultFast = units === "imperial" ? 4 * 60 : 150;

  return {
    fast: Math.max(
      PACE_ZONE_MIN_GAP,
      Math.min(defaultFast, roundDownToStep(fastestBoundary - 60, 30), fastestBoundary - PACE_ZONE_MIN_GAP)
    ),
    slow: Math.max(defaultSlow, roundUpToStep(slowestBoundary + 60, 60), slowestBoundary + PACE_ZONE_MIN_GAP),
  };
}

export function clampAscendingBoundary(
  boundaries: number[],
  index: number,
  nextValue: number,
  domain: { min: number; max: number },
  step: number,
  minGap: number
): number[] {
  const lower = index === 0 ? domain.min + minGap : boundaries[index - 1] + minGap;
  const upper = index === boundaries.length - 1 ? domain.max - minGap : boundaries[index + 1] - minGap;
  const next = clampNumber(roundToStep(nextValue, step), lower, upper);
  return boundaries.map((boundary, boundaryIndex) => boundaryIndex === index ? next : boundary);
}

export function clampDescendingBoundary(
  boundaries: number[],
  index: number,
  nextValue: number,
  domain: { fast: number; slow: number },
  step: number,
  minGap: number
): number[] {
  const lower = index === boundaries.length - 1 ? domain.fast + minGap : boundaries[index + 1] + minGap;
  const upper = index === 0 ? domain.slow - minGap : boundaries[index - 1] - minGap;
  const next = clampNumber(roundToStep(nextValue, step), lower, upper);
  return boundaries.map((boundary, boundaryIndex) => boundaryIndex === index ? next : boundary);
}

export function paceUnitBoundariesFromZones(zones: PaceZone[], units: Units): number[] {
  const boundaries = paceZonesToBoundaries(zones) ?? paceZonesToBoundaries(DEFAULT_PACE_ZONES) ?? [420, 360, 315, 285, 255];
  return boundaries.map((boundary) => paceSecondsPerKmToUnitSeconds(boundary, units));
}

export function paceZonesFromUnitBoundaries(boundaries: number[], units: Units): PaceZone[] | null {
  return paceBoundariesToZones(
    boundaries.map((boundary) => Math.round(paceUnitSecondsToSecondsPerKm(boundary, units)))
  );
}
