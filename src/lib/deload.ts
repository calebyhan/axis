import { startOfWeekDateKey } from "@/lib/time-zone";
import type { TrainingLoadPoint } from "@/lib/training-load";

export interface DeloadAdvice {
  recommended: boolean;
  /** Plain sentences, strongest first. Empty when nothing stands out. */
  reasons: string[];
  /** Full weeks since the last clearly lighter one. */
  weeksSinceEasy: number;
}

export const EASY_WEEK_STEPS = "Take an easier week: keep the weights, do about half the sets, and run easy.";

const MIN_HISTORY_DAYS = 28;
/** Fitness (CTL) starts at zero and needs about this long before form (TSB) means anything. */
const TRUSTED_FORM_DAYS = 84;
const LOAD_SPIKE = 1.5;
/** A spike must also beat a typical week, or a normal week after time off would count as one. */
const ABOVE_TYPICAL_WEEK = 1.2;
const DEEP_FATIGUE_TSB = -20;
const MILD_FATIGUE_TSB = -10;
const LONG_BLOCK_WEEKS = 6;
const EASY_WEEK = 0.7;
const STALLED_LIFTS = 2;

function averageLoad(points: TrainingLoadPoint[]): number {
  return points.reduce((sum, point) => sum + point.dailyTL, 0) / points.length;
}

/** Last 7 days against the last 28. Unlike ATL/CTL, this is accurate from the first month on. */
export function loadRatio(points: TrainingLoadPoint[]): number {
  const usual = averageLoad(points.slice(-28));
  return usual > 0 ? averageLoad(points.slice(-7)) / usual : 0;
}

/** Form (TSB), or null while there is too little history to trust it. */
export function trustedForm(points: TrainingLoadPoint[]): number | null {
  return points.length >= TRUSTED_FORM_DAYS ? points[points.length - 1].tsb : null;
}

/** Sunday to Saturday totals, leaving out weeks that are not complete. */
export function completeWeekTotals(points: TrainingLoadPoint[]): number[] {
  const weeks = new Map<string, number[]>();
  for (const point of points) {
    const weekStart = startOfWeekDateKey(point.date);
    const week = weeks.get(weekStart) ?? [];
    week.push(point.dailyTL);
    weeks.set(weekStart, week);
  }
  return Array.from(weeks.entries())
    .filter(([, days]) => days.length === 7)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, days]) => days.reduce((sum, load) => sum + load, 0));
}

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function countWeeksSinceEasy(totals: number[]): number {
  const recent = totals.slice(-12);
  const usual = recent.reduce((sum, total) => sum + total, 0) / Math.max(1, recent.length);
  const lastEasy = totals.findLastIndex((total) => total <= usual * EASY_WEEK);
  return totals.length - 1 - lastEasy;
}

/**
 * Whether an easier week is due. `points` must be the whole daily history, ending today. A big jump
 * in load or deep fatigue is enough alone. A long block without a break needs a second sign.
 */
export function detectDeload(points: TrainingLoadPoint[], stalledLifts: number): DeloadAdvice | null {
  if (points.length < MIN_HISTORY_DAYS) return null;

  const ratio = loadRatio(points);
  const form = trustedForm(points);
  const weekTotals = completeWeekTotals(points);
  const weeksSinceEasy = countWeeksSinceEasy(weekTotals);
  const lastSevenDays = averageLoad(points.slice(-7)) * 7;

  const spike = ratio > LOAD_SPIKE && lastSevenDays > median(weekTotals.slice(-12)) * ABOVE_TYPICAL_WEEK;
  const deepFatigue = form !== null && form < DEEP_FATIGUE_TSB;
  const longBlock = weeksSinceEasy >= LONG_BLOCK_WEEKS;
  const stalled = stalledLifts >= STALLED_LIFTS;
  const tired = form !== null && form < MILD_FATIGUE_TSB;

  const reasons = [
    spike ? `Your last 7 days were ${ratio.toFixed(1)}× your usual load.` : null,
    deepFatigue ? `Fatigue is well above fitness (form ${Math.round(form)}).` : null,
    longBlock ? `It's been ${weeksSinceEasy} weeks since an easier week.` : null,
    stalled ? `${stalledLifts} lifts have stalled.` : null,
  ].filter((reason): reason is string => reason !== null);

  return { recommended: spike || deepFatigue || (longBlock && (stalled || tired)), reasons, weeksSinceEasy };
}
