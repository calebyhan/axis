"use client";

import Link from "next/link";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { CHART_TOOLTIP_PROPS, CHART_GRID_PROPS, CHART_TICK, formatChartDate } from "@/components/stats/chartTheme";
import { MuscleHeatmap } from "@/components/heatmap/MuscleHeatmap";
import { BalanceScoreCard } from "@/components/strength/BalanceScoreCard";
import { Stat } from "@/components/ui/Stat";
import type { StalledLift } from "@/lib/queries/stats";
import type { StrengthBalanceSummary } from "@/lib/strength-balance";
import { weightUnit, formatWeight } from "@/lib/units";
import { STATS_RANGE_CONTEXT_LABELS, type TimeRange } from "@/lib/stats-ranges";
import type { MuscleGroup, MuscleHeatmapDetails, Units } from "@/types";


interface WorkoutSummary {
  sessionCount: number;
  totalSets: number;
  totalVolume: number;
  topExercises: { id: string; name: string; volume: number; sets: number }[];
  muscleCoverage: Partial<Record<MuscleGroup, number>>;
  muscleDetails: MuscleHeatmapDetails;
  strengthBalance: StrengthBalanceSummary;
}

interface Props {
  workoutSummary: WorkoutSummary;
  volumeChartData: { period: string; volume: number }[];
  stalledLifts: StalledLift[];
  timeRange: TimeRange;
  units: Units;
}

export default function WorkoutTab({ workoutSummary, volumeChartData, stalledLifts, timeRange, units }: Props) {
  const activeMuscleCount = Object.values(workoutSummary.muscleCoverage).filter((count) => (count ?? 0) > 0).length;
  const hasMuscleCoverage = activeMuscleCount > 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="card grid gap-x-4 gap-y-5 p-5 grid-cols-3">
        <Stat label="Sessions" value={String(workoutSummary.sessionCount)} />
        <Stat
          label="Volume"
          unit={weightUnit(units)}
          value={workoutSummary.totalVolume === 0 ? "—" : formatWeight(workoutSummary.totalVolume, units)}
        />
        <Stat label="Sets" value={String(workoutSummary.totalSets)} />
      </div>

      <div className="mobile-landscape-stack lg:grid lg:grid-cols-2 lg:gap-4 flex flex-col gap-4">
        <div className="card p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="section-title">Muscles</h3>
              <p className="mt-1 text-xs text-muted">
                {hasMuscleCoverage ? `${activeMuscleCount} groups trained` : "No strength sets for this period."}
              </p>
            </div>
            {workoutSummary.totalSets > 0 && (
              <span className="text-sm text-muted">
                {workoutSummary.totalSets} sets
              </span>
            )}
          </div>
          <div className="mt-4 flex items-center justify-center gap-6">
            <MuscleHeatmap
              coverage={workoutSummary.muscleCoverage}
              details={workoutSummary.muscleDetails}
              tooltipContext={STATS_RANGE_CONTEXT_LABELS[timeRange]}
              size="full"
            />
            <MuscleHeatmap
              coverage={workoutSummary.muscleCoverage}
              details={workoutSummary.muscleDetails}
              tooltipContext={STATS_RANGE_CONTEXT_LABELS[timeRange]}
              size="full"
              showBack
            />
          </div>
        </div>

        <div className="card p-5">
          <h3 className="section-title mb-4">Volume ({weightUnit(units)})</h3>
          {volumeChartData.length === 0 ? (
            <p className="text-muted text-sm">No data for this period.</p>
          ) : (
            <div className="h-40">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={volumeChartData}>
                  <CartesianGrid {...CHART_GRID_PROPS} />
                  <XAxis
                    dataKey="period"
                    tick={CHART_TICK}
                    tickLine={false}
                    tickFormatter={formatChartDate}
                  />
                  <YAxis
                    tick={CHART_TICK}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v)}
                  />
                  <Tooltip
                    {...CHART_TOOLTIP_PROPS}
                    formatter={(v) => [`${v} ${weightUnit(units)}`, "Volume"]}
                  />
                  <Bar maxBarSize={36} dataKey="volume" fill="var(--accent)" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <BalanceScoreCard
          balance={workoutSummary.strengthBalance}
          contextLabel={STATS_RANGE_CONTEXT_LABELS[timeRange]}
          compact
          showInactiveAxes={workoutSummary.totalSets > 0}
        />

        {stalledLifts.length > 0 && (
          <div className="card p-5">
            <h3 className="section-title">Stalled lifts</h3>
            <p className="mt-1 text-[0.8125rem] text-muted">
              No progress for at least 4 sessions and 3 weeks. Try more reps at a lighter weight, or a close variation.
            </p>
            <ul className="mt-3 divide-y divide-line">
              {stalledLifts.map((lift) => (
                <li key={lift.exerciseId} className="flex items-baseline justify-between gap-4 py-2.5 last:pb-0">
                  <Link href={`/stats/exercise/${lift.exerciseId}`} className="min-w-0 truncate text-[0.9375rem] font-medium hover:text-accent">{lift.name}</Link>
                  <span className={`shrink-0 text-[0.8125rem] ${lift.slipping ? "text-warn" : "text-muted"}`}>
                    {lift.slipping ? "Slipping" : "Level"}, {lift.sessions} sessions
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {workoutSummary.topExercises.length > 0 && (
          <div className="mobile-landscape-unspan card p-5 lg:col-span-2">
            <h3 className="section-title mb-3">Top exercises by volume</h3>
            <div className="flex flex-col gap-3">
              {(() => {
                const maxVol = workoutSummary.topExercises[0].volume;
                return workoutSummary.topExercises.map((ex) => {
                  const displayVol = units === "imperial" ? Math.round(ex.volume * 2.20462) : ex.volume;
                  const maxDisplay = units === "imperial" ? Math.round(maxVol * 2.20462) : maxVol;
                  return (
                    <div key={ex.id} className="flex flex-col gap-1">
                      <div className="flex min-w-0 flex-col gap-1 text-sm sm:flex-row sm:justify-between">
                        <Link href={`/stats/exercise/${ex.id}`} className="truncate pr-2 font-medium hover:text-accent">{ex.name}</Link>
                        <span className="text-muted shrink-0">
                          {formatWeight(ex.volume, units)} {weightUnit(units)}, {ex.sets} sets
                        </span>
                      </div>
                      <div className="h-1.5 bg-fill rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${(displayVol / maxDisplay) * 100}%` }}
                        />
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
