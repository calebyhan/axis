import { startOfWeekDateKey } from "@/lib/time-zone";
import type { TrainingLoadPoint } from "@/lib/training-load";

export interface VolumeRecommendation {
  baselineWeeklyTL: number;
  suggestedWeeklyTL: number;
  band: "ramp" | "maintain" | "deload";
  tsb: number;
  acwr: number;
  rationale: string;
}

const MIN_COMPLETE_WEEKS = 4;
const RAMP_FACTOR = 1.05;
const MAINTAIN_FACTOR = 1;
const DELOAD_FACTOR = 0.85;
const MIN_SUGGESTED_TL = 20;

// ACWR (acute:chronic workload ratio) thresholds follow the standard 0.8-1.3
// "sweet spot" / >1.5 injury-risk bands from sports-science literature.
export function computeSuggestedWeeklyLoad(points: TrainingLoadPoint[]): VolumeRecommendation | null {
  if (points.length === 0) return null;

  const weeks = new Map<string, TrainingLoadPoint[]>();
  for (const point of points) {
    const weekStart = startOfWeekDateKey(point.date);
    const bucket = weeks.get(weekStart) ?? [];
    bucket.push(point);
    weeks.set(weekStart, bucket);
  }

  const completeWeeks = Array.from(weeks.entries())
    .filter(([, bucket]) => bucket.length === 7)
    .sort(([a], [b]) => a.localeCompare(b));

  if (completeWeeks.length < MIN_COMPLETE_WEEKS) return null;

  const recentWeeks = completeWeeks.slice(-MIN_COMPLETE_WEEKS);
  const weeklyTotals = recentWeeks.map(([, bucket]) => bucket.reduce((sum, p) => sum + p.dailyTL, 0));
  const baselineWeeklyTL = weeklyTotals.reduce((sum, tl) => sum + tl, 0) / weeklyTotals.length;

  const latest = points[points.length - 1];
  const acwr = latest.ctl > 0 ? latest.atl / latest.ctl : 0;
  const tsb = latest.tsb;

  let band: VolumeRecommendation["band"];
  let rampFactor: number;
  let rationale: string;

  if (tsb < -20 || acwr > 1.5) {
    band = "deload";
    rampFactor = DELOAD_FACTOR;
    rationale = "Fatigue is running high relative to fitness — recommend a deload week.";
  } else if (tsb < -10 || acwr > 1.3) {
    band = "maintain";
    rampFactor = MAINTAIN_FACTOR;
    rationale = "Form is dipping — hold volume steady rather than pushing further.";
  } else {
    band = "ramp";
    rampFactor = RAMP_FACTOR;
    rationale = "Fitness and fatigue are in a healthy range — safe to build volume.";
  }

  const suggestedWeeklyTL = Math.max(MIN_SUGGESTED_TL, Math.round(baselineWeeklyTL * rampFactor));

  return {
    baselineWeeklyTL: Math.round(baselineWeeklyTL),
    suggestedWeeklyTL,
    band,
    tsb,
    acwr: Math.round(acwr * 100) / 100,
    rationale,
  };
}
