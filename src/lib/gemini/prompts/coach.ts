import type { CoachContext } from "@/lib/queries/coach";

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

function describeGoal(goal: CoachContext["goals"][number]): string {
  const parts = [`"${goal.title}"`];
  if (goal.metric && goal.target_value != null) {
    const label = GOAL_METRIC_LABELS[goal.metric] ?? goal.metric;
    parts.push(`(target ${label}: ${goal.target_value}${goal.target_unit ? ` ${goal.target_unit}` : ""})`);
  }
  if (goal.target_date) parts.push(`by ${goal.target_date}`);
  if (goal.description) parts.push(`— ${goal.description}`);
  return parts.join(" ");
}

// Builds the system instruction sent with every turn of a coach conversation. The context
// (goals + weekly training numbers) is re-serialized on every call rather than cached in the
// conversation history, so the coach always reasons from the athlete's current state.
export function buildCoachSystemPrompt(context: CoachContext): string {
  const { goals, weekly } = context;

  const goalLines = goals.length > 0
    ? goals.map((g) => `- ${describeGoal(g)}`).join("\n")
    : "- No active goals set yet. If relevant, suggest the athlete add one in the Goals tab.";

  const { currentWeek, highlights } = weekly;
  const highlightLines = highlights.length > 0
    ? highlights.map((h) => `- ${h.label}`).join("\n")
    : "- No large week-over-week deltas in load or adherence.";

  const prLine = currentWeek.prCount > 0
    ? `This week's PRs: ${currentWeek.prExerciseNames.join(", ")}.`
    : "No PRs this week.";

  return `You are the AI coach inside a personal fitness dashboard called Axis. You have access to the athlete's current goals and this week's training data, shown below. Answer their questions and give advice grounded in this data — reference specific numbers when they're relevant, but don't recite the entire context back if it isn't relevant to the question. Be direct and matter-of-fact, like an experienced coach, not a hype-man. Keep replies focused; use short paragraphs or a few bullet points, not walls of text.

Active goals:
${goalLines}

This week's cross-domain highlights (most notable first):
${highlightLines}

Other context for this week:
- Fitness/fatigue: CTL ${currentWeek.ctl.toFixed(1)}, ATL ${currentWeek.atl.toFixed(1)}, TSB ${currentWeek.tsb.toFixed(1)}.
- Run training load: ${currentWeek.runTL}. Strength training load: ${currentWeek.strengthTL}.
- Adherence to plan this week: ${currentWeek.adherenceRate != null ? `${Math.round(currentWeek.adherenceRate)}%` : "not enough data yet"}.
- Body weight trend: ${currentWeek.bodyWeightTrend}.
- ${prLine}

If the athlete asks something this data can't answer, say so rather than guessing.`;
}
