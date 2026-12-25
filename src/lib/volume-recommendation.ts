import { completeWeekTotals, loadRatio, trustedForm, type DeloadAdvice } from "@/lib/deload";
import type { TrainingLoadPoint } from "@/lib/training-load";

export interface VolumeRecommendation {
  baselineWeeklyTL: number;
  suggestedWeeklyTL: number;
  band: "ramp" | "maintain" | "deload";
  rationale: string;
}

const MIN_COMPLETE_WEEKS = 4;
const RAMP_FACTOR = 1.05;
const MAINTAIN_FACTOR = 1;
const DELOAD_FACTOR = 0.6;
const MIN_SUGGESTED_TL = 20;

/** `points` must be the whole daily history, ending today, and `deload` the advice for the same. */
export function computeSuggestedWeeklyLoad(
  points: TrainingLoadPoint[],
  deload: DeloadAdvice | null
): VolumeRecommendation | null {
  const recentWeeks = completeWeekTotals(points).slice(-MIN_COMPLETE_WEEKS);
  if (recentWeeks.length < MIN_COMPLETE_WEEKS) return null;

  const baselineWeeklyTL = recentWeeks.reduce((sum, total) => sum + total, 0) / recentWeeks.length;
  const form = trustedForm(points);

  let band: VolumeRecommendation["band"];
  let factor: number;
  let rationale: string;

  if (deload?.recommended) {
    band = "deload";
    factor = DELOAD_FACTOR;
    rationale = `${deload.reasons.join(" ")} Take an easier week: keep the weights, do about half the sets, and run easy.`;
  } else if ((form !== null && form < -10) || loadRatio(points) > 1.3) {
    band = "maintain";
    factor = MAINTAIN_FACTOR;
    rationale = "Fatigue is building. Hold steady this week rather than adding more.";
  } else {
    band = "ramp";
    factor = RAMP_FACTOR;
    rationale = "Fitness and fatigue are in a healthy range. You can add a little.";
  }

  return {
    baselineWeeklyTL: Math.round(baselineWeeklyTL),
    suggestedWeeklyTL: Math.max(MIN_SUGGESTED_TL, Math.round(baselineWeeklyTL * factor)),
    band,
    rationale,
  };
}
