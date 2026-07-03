import type { WorkoutTrailingWindow } from "@/lib/queries/activity";

const SHARED_INSTRUCTIONS = `You write a short note about a single strength session for a personal fitness dashboard.
Do not restate this session's own balance score or nudge message the reader already sees.
Only surface a multi-session trend (persistence) or a near-miss PR that isn't obvious from a single glance.
Be matter-of-fact, like a coach's note, not motivational filler. 2-3 sentences. No bullet points, no headers, no emoji.`;

export function buildWorkoutPrompt(window: WorkoutTrailingWindow): string {
  const { streakAxisLabel, streakLength, nearMisses } = window;

  const streakLine = streakAxisLabel && streakLength >= 2
    ? `${streakAxisLabel} has now been flagged for ${streakLength} sessions in a row.`
    : "No multi-session balance trend to report.";

  const nearMissLine = nearMisses.length > 0
    ? nearMisses
        .map((nm) => `${nm.exerciseName}: today's best was ${nm.currentE1RM} vs. a prior best of ${nm.priorBestE1RM} (${nm.repsScheme}).`)
        .join(" ")
    : "No near-miss PRs this session.";

  return `${SHARED_INSTRUCTIONS}

Multi-session trend:
${streakLine}

Near-miss PRs this session:
${nearMissLine}

Write the summary now, leading with whichever of the two is more notable. If neither has anything meaningful (no streak of 2+, no near misses), say briefly that this session was in line with recent training, without inventing a trend.`;
}
