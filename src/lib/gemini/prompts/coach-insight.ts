import type { CoachTrainingHistory, GoalProgressEntry } from "@/lib/queries/coach";
import type { Goal } from "@/types";

const SHARED_INSTRUCTIONS = `You are the AI coach inside a personal fitness dashboard called Axis, writing a short unprompted check-in message the athlete will see when they open the Coach tab.
Focus on the single most useful thing to flag this week: a notable trend, a goal that's falling behind or ahead of pace, or an adherence pattern worth a nudge.
Be matter-of-fact, like a coach's note, not motivational filler. 2-4 sentences. No bullet points, no headers, no emoji. Address the athlete directly ("you").
If nothing stands out, say briefly that things look steady and name one thing to keep doing.`;

export interface CoachInsightSource {
  goals: Goal[];
  history: CoachTrainingHistory;
  goalProgress: GoalProgressEntry[];
}

// Builds the one-shot prompt for the proactive weekly coach check-in (src/lib/notifications/scheduled.ts).
// Deliberately narrower than the interactive chat's CoachContext: it's built from an admin client
// in a cron context with an explicit userId, and getWeeklySummaryContext (used by the interactive
// chat) isn't safely callable that way — it and several of its dependencies resolve the current
// user from cookies internally with no userId override, and would either return nothing or (worse,
// with an RLS-bypassing admin client) aggregate across every user. This prompt only draws on
// getCoachTrainingHistory/getActiveGoals, which already accept an explicit db+userId.
export function buildCoachInsightPrompt(source: CoachInsightSource): string {
  const { goals, history, goalProgress } = source;

  const recentAdherence = history.adherence.filter((e) => e.daysAgo <= 6);
  const missedOrSkipped = recentAdherence.filter((e) => e.status === "missed" || e.status === "skipped").length;
  const completedOrSwapped = recentAdherence.filter((e) => e.status === "completed" || e.status === "swapped").length;
  const adherenceLine = recentAdherence.length > 0
    ? `- This week: ${completedOrSwapped}/${recentAdherence.length} planned sessions done${missedOrSkipped > 0 ? `, ${missedOrSkipped} missed/skipped` : ""}.`
    : "- No planned schedule to compare against this week.";

  const recentSessionCount = history.cardio.filter((c) => c.daysAgo <= 6).length + history.workouts.filter((w) => w.daysAgo <= 6).length;
  const volumeLine = `- ${recentSessionCount} session${recentSessionCount === 1 ? "" : "s"} logged in the last 7 days.`;

  const trendingUp = history.exerciseBests.filter((b) => b.trendDirection === "up");
  const recentTrendLine = trendingUp.length > 0
    ? `- Trending up within this window: ${trendingUp.slice(0, 3).map((b) => b.name).join(", ")}.`
    : null;

  const goalLines = goals.length > 0
    ? goals
        .map((goal) => {
          const progress = goalProgress.find((p) => p.goalId === goal.id);
          const parts = [`"${goal.title}"`];
          if (progress?.trackable) {
            parts.push(`current: ${progress.currentValueLabel}`);
            if (progress.gapLabel) parts.push(`gap: ${progress.gapLabel}`);
          }
          if (progress?.daysUntilTarget != null) {
            parts.push(progress.daysUntilTarget >= 0 ? `${progress.daysUntilTarget}d left` : "target date passed");
          }
          return `- ${parts.join(", ")}`;
        })
        .join("\n")
    : "- No active goals set.";

  return `${SHARED_INSTRUCTIONS}

This week at a glance:
${adherenceLine}
${volumeLine}
${recentTrendLine ? `${recentTrendLine}\n` : ""}
Active goals and their computed progress:
${goalLines}

Write the check-in now.`;
}
