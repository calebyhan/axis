export const dynamic = "force-dynamic";
export const metadata = { title: "Stats — Axis", description: "Training trends and performance charts" };

import { getStatsData } from "@/lib/queries/stats";
import { getUserUnits } from "@/lib/queries/profile";
import { DEFAULT_TIME_RANGE, VALID_TIME_RANGES, type TimeRange } from "@/lib/stats-ranges";
import { StatsClient } from "@/components/stats/StatsClient";

function parseRange(raw: string | undefined): TimeRange {
  return VALID_TIME_RANGES.includes(raw as TimeRange) ? (raw as TimeRange) : DEFAULT_TIME_RANGE;
}

export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const { range } = await searchParams;
  const timeRange = parseRange(range);

  const [stats, units] = await Promise.all([getStatsData(timeRange), getUserUnits()]);

  return (
    <div className="page-shell">
      <div className="page-header">
        <div>
          <h1 className="page-title">Stats</h1>
        </div>
      </div>
      <StatsClient
        timeRange={timeRange}
        initialVolumeData={stats.volume}
        initialRunningData={stats.running}
        predictionData={stats.predictions}
        initialBodyData={stats.body}
        workoutSummary={stats.workoutSummary}
        workoutPersonalRecords={stats.personalRecords}
        trainingLoad={stats.trainingLoad}
        advice={stats.advice}
        adherence={stats.adherence}
        planCalendarData={stats.calendar}
        previousOverview={stats.previousOverview}
        units={units}
      />
    </div>
  );
}
