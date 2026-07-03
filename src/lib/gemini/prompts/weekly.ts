import type { WeeklySummaryContext } from "@/lib/queries/stats";

const SHARED_INSTRUCTIONS = `You write a short training summary for a personal fitness dashboard.
Do not restate raw numbers the reader already sees on screen (load scores, adherence percentage, PR counts).
Only surface trends, comparisons, or relationships between them that aren't obvious from a single glance.
Be matter-of-fact, like a coach's note, not motivational filler. 2-3 sentences. No bullet points, no headers, no emoji.`;

export function buildWeeklyPrompt(context: WeeklySummaryContext): string {
  const { currentWeek, highlights } = context;

  const highlightLines = highlights.length > 0
    ? highlights.map((h) => `- ${h.label}`).join("\n")
    : "- No large week-over-week deltas in load or adherence.";

  const prLine = currentWeek.prCount > 0
    ? `This week's PRs: ${currentWeek.prExerciseNames.join(", ")}.`
    : "No PRs this week.";

  return `${SHARED_INSTRUCTIONS}

Lead with whichever of these cross-domain relationships is most notable (they are listed most notable first):
${highlightLines}

Other context for this week:
- Fitness/fatigue: CTL ${currentWeek.ctl.toFixed(1)}, ATL ${currentWeek.atl.toFixed(1)}, TSB ${currentWeek.tsb.toFixed(1)}.
- Body weight trend: ${currentWeek.bodyWeightTrend}.
- ${prLine}

Write the summary now, connecting at least two of the above domains (e.g. load vs. adherence, or load vs. body weight) rather than describing just one.`;
}
