import type { RunTrailingWindow } from "@/lib/queries/activity";

const SHARED_INSTRUCTIONS = `You write a short note about a single run for a personal fitness dashboard.
Do not restate raw stats the reader already sees (pace, distance, duration, heart rate).
Only surface a comparison against the runner's own recent history that isn't obvious from a single glance.
Be matter-of-fact, like a coach's note, not motivational filler. 2-3 sentences. No bullet points, no headers, no emoji.`;

export function buildRunPrompt(window: RunTrailingWindow): string {
  const { tier, entries, vdotDeltaVsPeers, hrDriftVsPeers } = window;

  const peerCount = entries.length;
  const vdotLine = vdotDeltaVsPeers != null
    ? `Estimated VDOT (fitness proxy) is ${vdotDeltaVsPeers >= 0 ? "up" : "down"} ${Math.abs(vdotDeltaVsPeers).toFixed(1)} points vs. the median of those ${peerCount} runs.`
    : "Not enough same-tier history to estimate a VDOT trend.";
  const hrLine = hrDriftVsPeers != null
    ? `At a matched pace, average heart rate was ${hrDriftVsPeers >= 0 ? "+" : ""}${hrDriftVsPeers} bpm vs. those recent same-pace efforts.`
    : "No recent same-tier runs at a close enough pace to compare heart rate.";

  return `${SHARED_INSTRUCTIONS}

This run was classified as a "${tier}" effort. It is being compared against the last ${peerCount} runs of the same tier.
${vdotLine}
${hrLine}

Write the summary now, referencing the "${tier}"-tier comparison directly rather than describing this run in isolation.`;
}
