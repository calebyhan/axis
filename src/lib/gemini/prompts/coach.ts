import type {
  CoachContext,
  CoachAdherenceEntry,
  CoachCardioEntry,
  CoachExerciseBest,
  CoachTrainingHistory,
  CoachWorkoutEntry,
  GoalProgressEntry,
} from "@/lib/queries/coach";
import { distanceUnit, formatDistance, formatPace, formatWeight, weightUnit } from "@/lib/units";
import { describeFeel } from "@/lib/exercise-feel";
import type { HRZone } from "@/lib/hr-zones";
import { formatPaceSeconds, paceSecondsPerKmToUnitSeconds, PACE_ZONE_NAMES, type PaceZone } from "@/lib/pace-zones";
import type { StrengthBalanceSummary } from "@/lib/strength-balance";
import type { Units } from "@/types";

const HR_ZONE_NAMES = ["Zone 1 (recovery)", "Zone 2 (easy/aerobic)", "Zone 3 (moderate)", "Zone 4 (threshold)", "Zone 5 (max/anaerobic)"];

const GOAL_METRIC_LABELS: Record<string, string> = {
  "5k_time": "5K time",
  "10k_time": "10K time",
  half_marathon_time: "half marathon time",
  marathon_time: "marathon time",
  ftp: "FTP",
  bench_1rm: "bench press 1RM",
  squat_1rm: "squat 1RM",
  deadlift_1rm: "deadlift 1RM",
  overhead_press_1rm: "overhead press 1RM",
  body_weight: "body weight",
  weekly_run_volume: "weekly run volume",
  weekly_strength_sessions: "weekly strength sessions",
  custom: "custom metric",
};

const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  run: "Run",
  manual_run: "Run (manual)",
  ride: "Ride",
};

const TREND_LABELS: Record<CoachExerciseBest["trendDirection"], string> = {
  up: "trending up",
  down: "trending down",
  flat: "flat",
  insufficient: "not enough sessions in this window to call a trend",
};

const ADHERENCE_STATUS_LABELS: Record<CoachAdherenceEntry["status"], string> = {
  completed: "completed as planned",
  swapped: "done, but on a different day than planned",
  missed: "missed",
  skipped: "intentionally skipped/rested",
  pending: "not yet due",
};

// Lifetime bests for lifts the athlete hasn't touched in a long time add little and cost tokens.
const EXERCISE_BEST_LIMIT = 40;
// Only surface non-"completed" days — a full completed list would mostly restate the cardio/
// workout sections above.
const ADHERENCE_ENTRY_LIMIT = 60;

function dayLabel(date: string, daysAgo: number): string {
  if (daysAgo === 0) return `${date} (today)`;
  if (daysAgo === 1) return `${date} (yesterday)`;
  return `${date} (${daysAgo}d ago)`;
}

function describeCardio(entry: CoachCardioEntry, units: Units): string {
  const parts: string[] = [];
  parts.push(ACTIVITY_TYPE_LABELS[entry.type] ?? entry.type);
  if (entry.name) parts.push(`"${entry.name}"`);
  if (entry.distanceKm != null) parts.push(`${formatDistance(entry.distanceKm, units)} ${distanceUnit(units)}`);
  parts.push(`${entry.durationMin} min`);
  if (entry.avgPaceSecPerKm) parts.push(`avg ${formatPace(entry.avgPaceSecPerKm, units)}`);
  if (entry.avgHeartrate) parts.push(`HR ${entry.avgHeartrate}${entry.maxHeartrate ? `/${entry.maxHeartrate} max` : ""} bpm`);
  if (entry.elevationGainM) parts.push(`${Math.round(entry.elevationGainM)} m gain`);
  if (entry.sufferScore) parts.push(`suffer ${entry.sufferScore}`);
  if (entry.notes) parts.push(`note: ${entry.notes}`);
  return `- ${dayLabel(entry.date, entry.daysAgo)}: ${parts.join(", ")}`;
}

function describeExercise({ name, feel, sets }: CoachWorkoutEntry["exercises"][number], units: Units): string {
  const list = sets.map((set) => {
    // Rated once per exercise now. Older sets may have an RPE of their own.
    const oldRating = feel ? null : describeFeel(null, set.rpe);
    return `${set.reps}x${formatWeight(set.weight, units)}${oldRating ? ` @ ${oldRating}` : ""}`;
  });
  return `${name}: ${list.join(", ")}${feel ? ` (felt ${feel})` : ""}`;
}

function describeWorkout(entry: CoachWorkoutEntry, units: Units): string {
  const header = [
    `- ${dayLabel(entry.date, entry.daysAgo)}: ${entry.dayType ?? entry.name ?? "Workout"}`,
    `${entry.durationMin} min`,
    `${entry.totalSets} sets`,
    `${formatWeight(entry.volumeKg, units)} ${weightUnit(units)} total volume`,
  ].join(", ");

  if (!entry.detailed) {
    const names = entry.exercises.map((exercise) => exercise.name).join(", ");
    return names ? `${header} — ${names}` : header;
  }

  const lines = entry.exercises.map(
    (exercise) => `    - ${describeExercise(exercise, units)}`
  );
  if (entry.notes) lines.push(`    - note: ${entry.notes}`);
  return [header, ...lines].join("\n");
}

function describeExerciseBest(best: CoachExerciseBest, units: Units): string {
  const unit = weightUnit(units);
  const trendPart = best.trendDirection === "insufficient"
    ? TREND_LABELS.insufficient
    : `${TREND_LABELS[best.trendDirection]}${best.trendDeltaE1RM != null ? ` (${best.trendDeltaE1RM >= 0 ? "+" : ""}${formatWeight(Math.abs(best.trendDeltaE1RM), units)} ${unit} e1RM within this window)` : ""}`;
  return `- ${best.name}: best e1RM ${formatWeight(best.bestE1RM, units)} ${unit} (${best.bestReps}x${formatWeight(best.bestWeight, units)} on ${best.bestDate}); last done ${best.lastPerformed} across ${best.sessionCount} sessions; ${trendPart}`;
}

function section(title: string, lines: string[], emptyMessage: string): string {
  return `${title}\n${lines.length > 0 ? lines.join("\n") : emptyMessage}`;
}

function describeHRZone(zone: HRZone, index: number): string {
  const label = HR_ZONE_NAMES[index] ?? `Zone ${index + 1}`;
  const range = zone.max === -1 ? `${zone.min}+ bpm` : `${zone.min}–${zone.max} bpm`;
  return `- ${label}: ${range}`;
}

function describePaceZone(zone: PaceZone, index: number, units: Units): string {
  const label = PACE_ZONE_NAMES[index] ?? `Zone ${index + 1}`;
  const unitLabel = distanceUnit(units);
  const fast = formatPaceSeconds(paceSecondsPerKmToUnitSeconds(zone.min, units));
  const slow = zone.max === -1 ? null : formatPaceSeconds(paceSecondsPerKmToUnitSeconds(zone.max, units));
  // Pace zones run fast→slow as min→max seconds/km, the inverse of a normal numeric range:
  // min=0 means open-ended fast (fastest zone), max=-1 means open-ended slow (slowest zone).
  const range = zone.min === 0
    ? `faster than ${slow}/${unitLabel}`
    : zone.max === -1
      ? `slower than ${fast}/${unitLabel}`
      : `${fast}–${slow}/${unitLabel}`;
  return `- ${label}: ${range}`;
}

function describeAdherenceEntry(entry: CoachAdherenceEntry): string {
  const statusLabel = ADHERENCE_STATUS_LABELS[entry.status];
  const matchPart = entry.matchedActivityName ? ` (logged as "${entry.matchedActivityName}")` : "";
  return `- ${dayLabel(entry.date, entry.daysAgo)}: planned ${entry.kind} — ${entry.planned} — ${statusLabel}${matchPart}`;
}

function describeStrengthBalance(summary: StrengthBalanceSummary): string {
  const lines = [`Strength balance (${summary.label}, score ${summary.score ?? "n/a"}/100):`];
  for (const axis of summary.axes) {
    if (axis.status === "empty") continue;
    lines.push(`- ${axis.label}: ${axis.leftLabel} ${axis.left} vs. ${axis.rightLabel} ${axis.right} sets — ${axis.status}`);
  }
  for (const nudge of summary.nudges) {
    lines.push(`- Nudge: ${nudge.message}`);
  }
  return lines.join("\n");
}

function describeGoalProgress(goal: CoachContext["goals"][number], progress: GoalProgressEntry | undefined): string {
  const parts = [`"${goal.title}"`];
  if (goal.metric && goal.target_value != null) {
    const label = GOAL_METRIC_LABELS[goal.metric] ?? goal.metric;
    parts.push(`(target ${label}: ${goal.target_value}${goal.target_unit ? ` ${goal.target_unit}` : ""})`);
  }
  if (progress?.daysUntilTarget != null) {
    parts.push(progress.daysUntilTarget >= 0 ? `${progress.daysUntilTarget}d until target date` : `target date was ${Math.abs(progress.daysUntilTarget)}d ago`);
  } else if (goal.target_date) {
    parts.push(`by ${goal.target_date}`);
  }
  if (goal.description) parts.push(`— ${goal.description}`);

  const header = `- ${parts.join(" ")}`;
  if (!progress?.trackable) {
    return `${header}\n    - No automatic progress tracking for this metric yet — ask the athlete for a manual update if relevant.`;
  }

  const progressLines = [`    - Current: ${progress.currentValueLabel}`];
  if (progress.gapLabel) progressLines.push(`    - Gap to target: ${progress.gapLabel}`);
  return [header, ...progressLines].join("\n");
}

function buildHistorySections(history: CoachTrainingHistory): string {
  const { units } = history;

  const cardioSection = section(
    `Cardio sessions (last ${history.windowDays} days, newest first):`,
    history.cardio.map((entry) => describeCardio(entry, units)),
    "- None logged in this window."
  );

  const workoutSection = section(
    `Strength sessions (last ${history.windowDays} days, newest first; set-by-set detail on the most recent, exercise list only on older ones):`,
    history.workouts.map((entry) => describeWorkout(entry, units)),
    "- None logged in this window."
  );

  const bestsSection = section(
    `Lifetime strength bests (all history, most recently trained first; trend is within the last ${history.windowDays} days only):`,
    history.exerciseBests.slice(0, EXERCISE_BEST_LIMIT).map((best) => describeExerciseBest(best, units)),
    "- No strength sets logged yet."
  );

  const bodyWeightSection = section(
    `Body weight log (last ${history.windowDays} days, newest first):`,
    history.bodyWeight.map(
      (entry) => `- ${entry.date}: ${formatWeight(entry.weight, units)} ${weightUnit(units)}${entry.notes ? ` — ${entry.notes}` : ""}`
    ),
    "- No body weight entries in this window."
  );

  const scheduleSection = section(
    "Planned weekly schedule:",
    history.schedule.map((day) => `- ${day.day}: ${day.dayType ?? "rest"}`),
    "- No weekly schedule configured."
  );

  const hrZoneSection = `Heart rate zones (max HR ${history.maxHeartRate} bpm):\n${history.hrZones.map(describeHRZone).join("\n")}`;

  const paceZoneSection = `Pace zones:\n${history.paceZones.map((z, i) => describePaceZone(z, i, units)).join("\n")}`;

  const adherenceSection = section(
    `Plan adherence detail (last ${history.windowDays} days, non-"completed" days only — the "planned weekly schedule" above already covers the recurring pattern; this is what actually happened):`,
    history.adherence.filter((e) => e.status !== "completed").slice(0, ADHERENCE_ENTRY_LIMIT).map(describeAdherenceEntry),
    "- Every planned session in this window was completed as scheduled, or no schedule is configured."
  );

  const strengthBalanceSection = history.strengthBalance
    ? describeStrengthBalance(history.strengthBalance)
    : "Strength balance: no strength sessions logged in this window.";

  return [
    cardioSection,
    workoutSection,
    bestsSection,
    bodyWeightSection,
    scheduleSection,
    hrZoneSection,
    paceZoneSection,
    adherenceSection,
    strengthBalanceSection,
  ].join("\n\n");
}

// Builds the system instruction sent with every turn of a coach conversation. The context
// (goals, weekly aggregates, and the raw session history behind them) is re-serialized on every
// call rather than cached in the conversation history, so the coach always reasons from the
// athlete's current state.
export function buildCoachSystemPrompt(context: CoachContext): string {
  const { goals, weekly, history, goalProgress } = context;
  const progressByGoalId = new Map(goalProgress.map((p) => [p.goalId, p]));

  const goalLines = goals.length > 0
    ? goals.map((g) => describeGoalProgress(g, progressByGoalId.get(g.id))).join("\n")
    : "- No active goals set yet. If relevant, suggest the athlete add one in the Goals tab.";

  const { currentWeek, highlights } = weekly;
  const highlightLines = highlights.length > 0
    ? highlights.map((h) => `- ${h.label}`).join("\n")
    : "- No large week-over-week deltas in load or adherence.";

  const prLine = currentWeek.prCount > 0
    ? `This week's PRs: ${currentWeek.prExerciseNames.join(", ")}.`
    : "No PRs this week.";

  return `You are the AI coach inside a personal fitness dashboard called Axis. You have the athlete's goals (with progress already computed against each), their full training log for the last ${history.windowDays} days (every run, ride, and strength session, set by set), their lifetime strength bests, their body weight log, their planned weekly schedule, HR/pace zones, plan-adherence detail, and a strength-balance analysis — all shown below. Answer their questions and give advice grounded in this data.

Guidelines:
- Reference specific sessions, dates, and numbers when they're relevant. Don't recite context that isn't.
- Today is ${history.today} (athlete's time zone: ${history.timeZone}). Resolve relative dates like "yesterday" or "last Tuesday" against that.
- Weights and distances below are already in the athlete's preferred units (${weightUnit(history.units)}, ${distanceUnit(history.units)}). Use those units; never convert.
- Be direct and matter-of-fact, like an experienced coach, not a hype-man. Keep replies focused: short paragraphs or a few bullet points, not walls of text.
- The training load numbers (CTL/ATL/TSB, run TL, strength TL), adherence rate, per-goal progress/gap, strength-trend direction, and strength-balance verdict are all pre-computed by the app. State them as given — do not recompute, re-derive, or second-guess this arithmetic yourself.
- The athlete's real heart rate and pace zone boundaries are listed below. Use them to classify a session's avg/max HR or avg pace into a zone. You only have avg/max HR and avg pace per session, not a second-by-second breakdown, so you cannot state exact time spent in each zone — say so if asked for that level of precision, and reason from the averages instead.
- If a question needs data outside what's below (e.g. a session older than ${history.windowDays} days, GPS routes, splits, or sleep), say what you don't have rather than guessing.

Active goals (with computed progress):
${goalLines}

This week's cross-domain highlights (most notable first):
${highlightLines}

Aggregate numbers for this week:
- Fitness/fatigue: CTL ${currentWeek.ctl.toFixed(1)}, ATL ${currentWeek.atl.toFixed(1)}, TSB ${currentWeek.tsb.toFixed(1)}.
- Run training load: ${currentWeek.runTL}. Strength training load: ${currentWeek.strengthTL}.
- Adherence to plan this week: ${currentWeek.adherenceRate != null ? `${Math.round(currentWeek.adherenceRate)}%` : "not enough data yet"}.
- Body weight trend: ${currentWeek.bodyWeightTrend}.
- ${prLine}

${buildHistorySections(history)}`;
}
