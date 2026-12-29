"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Stat, StatGroup } from "@/components/ui/Stat";
import type { ReactNode } from "react";
import { CHART_LINE_TOOLTIP_PROPS, CHART_TOOLTIP_PROPS, CHART_GRID_PROPS, CHART_TICK, formatChartDate } from "@/components/stats/chartTheme";
import { getStatsChartBucketDateKey, type TimeRange } from "@/lib/stats-ranges";
import type { StatsOverviewSnapshot, TrainingAdvice, WorkoutPersonalRecord } from "@/lib/queries/stats";
import type { StrengthBalanceSummary } from "@/lib/strength-balance";
import type { TrainingLoadPoint } from "@/lib/training-load";
import type { AdherenceWeek } from "@/lib/adherence";
import { distanceUnit, formatDistance, formatPace, formatWeight, weightUnit } from "@/lib/units";
import type { BestEffort, MuscleGroup, MuscleHeatmapDetails, Units } from "@/types";

interface WorkoutSummary {
  sessionCount: number;
  totalSets: number;
  totalVolume: number;
  topExercises: { id: string; name: string; volume: number; sets: number }[];
  muscleCoverage: Partial<Record<MuscleGroup, number>>;
  muscleDetails: MuscleHeatmapDetails;
  strengthBalance: StrengthBalanceSummary;
}

interface RunningActivity {
  id: string;
  name: string | null;
  start_time: string;
  date: string;
  distance: number | null;
  avg_pace: number | null;
  suffer_score: number | null;
  avg_heartrate?: number | null;
  duration?: number | null;
  best_efforts?: BestEffort[] | null;
}

interface RunningPersonalRecord {
  activityId: string;
  activityName: string | null;
  startTime: string;
  date: string;
  effortName: string;
  elapsedTime: number;
  distance: number;
}

interface Props {
  timeRange: TimeRange;
  units: Units;
  current: StatsOverviewSnapshot;
  previous: StatsOverviewSnapshot | null;
  workoutSummary: WorkoutSummary;
  workoutPersonalRecords: WorkoutPersonalRecord[];
  volumeChartData: { period: string; volume: number }[];
  runningData: RunningActivity[];
  runChartData: { date: string; dist: number }[];
  bodyChartData: { date: string; body_weight: number; rolling: number }[];
  trainingLoad: TrainingLoadPoint[];
  advice: TrainingAdvice;
  adherence: AdherenceWeek[];
  personalRecords: RunningPersonalRecord[];
  latestLoad: TrainingLoadPoint | null;
  tsbInfo: { label: string; color: string } | null;
  trendBadge: { label: string; color: string };
}

type SignalTone = "good" | "attention" | "neutral";

interface Signal {
  tone: SignalTone;
  label: string;
  value: string;
  detail: string;
}

interface LatestPersonalRecord {
  startTime: string;
  recordedAt: string;
  label: string;
  detail: string;
}

function summarizeAdherence(adherence: AdherenceWeek[]) {
  const totals = adherence.reduce(
    (acc, week) => {
      acc.planned += week.summary.planned;
      acc.completed += week.summary.completed + week.summary.swapped;
      acc.missed += week.summary.missed;
      acc.skipped += week.summary.skipped;
      acc.pending += week.summary.pending;
      return acc;
    },
    { planned: 0, completed: 0, missed: 0, skipped: 0, pending: 0 }
  );

  return {
    ...totals,
    rate: totals.planned > 0 ? Math.round((totals.completed / totals.planned) * 100) : null,
  };
}

function percentDelta(current: number, previous: number | null | undefined): number | null {
  if (previous === null || previous === undefined || previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 100);
}

function deltaLabel(current: number | null, previous: number | null | undefined): string | null {
  if (current === null || previous === null || previous === undefined) return null;
  const diff = current - previous;
  if (diff === 0) return "No change";
  if (previous === 0) return "New";
  const pct = Math.round((diff / Math.abs(previous)) * 100);
  if (pct === 0) return "No change";
  return `${pct > 0 ? "+" : ""}${pct}%`;
}

function deltaTone(current: number | null, previous: number | null | undefined, lowerIsBetter = false): string {
  if (current === null || previous === null || previous === undefined || current === previous) return "text-faint";
  const improved = lowerIsBetter ? current < previous : current > previous;
  return improved ? "text-good" : "text-warn";
}

function formatElapsedTime(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = Math.round(secs % 60);
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
}

function formatDisplayWeight(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : value % 1 === 0 ? String(Math.round(value)) : value.toFixed(1);
}

function SectionHeader({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="section-title">{title}</h2>
        {detail && <p className="mt-0.5 text-sm text-muted">{detail}</p>}
      </div>
    </div>
  );
}

function StatDetail({ text, delta, tone }: { text: string; delta: string | null; tone: string }) {
  return (
    <>
      {text}
      {delta && delta !== "No change" && <span className={`ml-2 font-medium ${tone}`}>{delta}</span>}
    </>
  );
}

function NotableItem({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-2 break-words text-base font-semibold leading-snug">{value}</div>
      <div className="mt-1 text-xs text-faint">{detail}</div>
    </div>
  );
}

function DomainRow({
  label,
  value,
  detail,
  children,
}: {
  label: string;
  value: string;
  detail: string;
  children?: ReactNode;
}) {
  return (
    <div className="grid gap-3 border-t border-line py-4 first:border-t-0 first:pt-0 last:pb-0 lg:grid-cols-[11rem_minmax(0,1fr)_10rem] lg:items-center">
      <div className="flex min-w-0 items-start justify-between gap-3 lg:block">
        <div className="min-w-0">
          <div className="text-sm font-medium">{label}</div>
          <div className="mt-1 text-xs text-muted">{detail}</div>
        </div>
        <div className="shrink-0 max-w-[44%] break-words text-right text-sm font-semibold tabular-nums lg:hidden">{value}</div>
      </div>
      <div className="min-w-0">{children}</div>
      <div className="hidden break-words text-sm font-semibold lg:block lg:text-right">{value}</div>
    </div>
  );
}

function EmptyChart({ label }: { label: string }) {
  return (
    <div className="flex h-24 items-center justify-center rounded-xl bg-fill text-sm text-muted">
      {label}
    </div>
  );
}

function buildGroupedLoadData(timeRange: TimeRange, trainingLoad: TrainingLoadPoint[]) {
  const start = trainingLoad[0]?.date ?? null;
  const grouped = new Map<string, number>();

  for (const point of trainingLoad) {
    const period = getStatsChartBucketDateKey(timeRange, point.date, start);
    grouped.set(period, (grouped.get(period) ?? 0) + point.dailyTL);
  }

  return Array.from(grouped.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, load]) => ({ period, load: Math.round(load) }));
}

function buildWeekTimeline(
  trainingLoad: TrainingLoadPoint[],
  volumeChartData: { period: string; volume: number }[],
  runningData: RunningActivity[],
  adherence: AdherenceWeek[]
) {
  const dates = new Set<string>();
  for (const point of trainingLoad) dates.add(point.date);
  for (const point of volumeChartData) dates.add(point.period);
  for (const run of runningData) dates.add(run.date);
  for (const week of adherence) {
    for (const slot of week.slots) dates.add(slot.slot.date);
  }

  const volumeByDate = new Map(volumeChartData.map((point) => [point.period, point.volume]));
  const loadByDate = new Map(trainingLoad.map((point) => [point.date, point.dailyTL]));
  const runsByDate = new Map<string, number>();
  const planByDate = new Map<string, { completed: number; missed: number; pending: number; skipped: number }>();

  for (const run of runningData) {
    runsByDate.set(run.date, (runsByDate.get(run.date) ?? 0) + 1);
  }

  for (const week of adherence) {
    for (const item of week.slots) {
      const entry = planByDate.get(item.slot.date) ?? { completed: 0, missed: 0, pending: 0, skipped: 0 };
      if (item.status === "completed" || item.status === "swapped") entry.completed += 1;
      if (item.status === "missed") entry.missed += 1;
      if (item.status === "pending") entry.pending += 1;
      if (item.status === "skipped") entry.skipped += 1;
      planByDate.set(item.slot.date, entry);
    }
  }

  return Array.from(dates)
    .sort()
    .map((date) => ({
      date,
      label: formatChartDate(date),
      load: Math.round(loadByDate.get(date) ?? 0),
      volume: volumeByDate.get(date) ?? 0,
      runs: runsByDate.get(date) ?? 0,
      plan: planByDate.get(date) ?? { completed: 0, missed: 0, pending: 0, skipped: 0 },
    }));
}

function buildSignals({
  current,
  previous,
  plan,
  workoutSummary,
  workoutPersonalRecords,
  personalRecords,
  latestLoad,
  advice,
  trendBadge,
}: {
  current: StatsOverviewSnapshot;
  previous: StatsOverviewSnapshot | null;
  plan: ReturnType<typeof summarizeAdherence>;
  workoutSummary: WorkoutSummary;
  workoutPersonalRecords: WorkoutPersonalRecord[];
  personalRecords: RunningPersonalRecord[];
  latestLoad: TrainingLoadPoint | null;
  advice: TrainingAdvice;
  trendBadge: { label: string; color: string };
}): Signal[] {
  const signals: Signal[] = [];
  const volumeDelta = percentDelta(current.totalVolume, previous?.totalVolume);
  const runDelta = percentDelta(current.runDistanceKm, previous?.runDistanceKm);
  const balanceNudge = workoutSummary.strengthBalance.nudges[0];

  if (advice.deload?.recommended) {
    signals.push({
      tone: "attention",
      label: "Recovery",
      value: "Deload due",
      detail: `${advice.deload.reasons.join(" ")} See the Plan tab for a target.`,
    });
  }

  if (advice.stalledLifts.length > 0) {
    const names = advice.stalledLifts.slice(0, 3).map((lift) => lift.name).join(", ");
    const more = advice.stalledLifts.length - 3;
    signals.push({
      tone: "attention",
      label: "Stalled lifts",
      value: String(advice.stalledLifts.length),
      detail: more > 0 ? `${names} and ${more} more.` : `${names}.`,
    });
  }

  if (plan.rate !== null) {
    signals.push({
      tone: plan.missed > 0 ? "attention" : plan.rate >= 85 ? "good" : "neutral",
      label: "Plan",
      value: `${plan.completed}/${plan.planned}`,
      detail: plan.missed > 0 ? `${plan.missed} missed planned slot${plan.missed === 1 ? "" : "s"}.` : `${plan.rate}% completion in range.`,
    });
  }

  if (volumeDelta !== null && Math.abs(volumeDelta) >= 10) {
    signals.push({
      tone: volumeDelta > 0 ? "good" : "attention",
      label: "Strength",
      value: `${volumeDelta > 0 ? "+" : ""}${volumeDelta}%`,
      detail: "Lifted volume versus comparable prior range.",
    });
  }

  if (runDelta !== null && Math.abs(runDelta) >= 10) {
    signals.push({
      tone: runDelta > 0 ? "good" : "neutral",
      label: "Running",
      value: `${runDelta > 0 ? "+" : ""}${runDelta}%`,
      detail: "Running distance versus comparable prior range.",
    });
  }

  if (balanceNudge) {
    signals.push({
      tone: balanceNudge.severity === "warning" ? "attention" : "neutral",
      label: "Balance",
      value: workoutSummary.strengthBalance.score === null ? "—" : String(workoutSummary.strengthBalance.score),
      detail: balanceNudge.message,
    });
  }

  if (!advice.deload?.recommended && latestLoad && latestLoad.tsb < -10) {
    signals.push({
      tone: latestLoad.tsb < -30 ? "attention" : "neutral",
      label: "Load",
      value: `${latestLoad.tsb}`,
      detail: "TSB is below neutral for the range.",
    });
  }

  const prCount = personalRecords.length + workoutPersonalRecords.length;

  if (prCount > 0) {
    signals.push({
      tone: "good",
      label: "PRs",
      value: String(prCount),
      detail: `PR${prCount === 1 ? "" : "s"} recorded in range.`,
    });
  }

  if (current.weighIns === 0) {
    signals.push({
      tone: "neutral",
      label: "Body",
      value: "No data",
      detail: "No weigh-ins in this range.",
    });
  } else {
    signals.push({
      tone: "neutral",
      label: "Body",
      value: trendBadge.label,
      detail: `${current.weighIns} weigh-in${current.weighIns === 1 ? "" : "s"} in range.`,
    });
  }

  return signals.slice(0, 6);
}

function SignalRow({ signal }: { signal: Signal }) {
  const toneClass =
    signal.tone === "good" ? "text-good" : signal.tone === "attention" ? "text-warn" : "text-muted";

  return (
    <div className="grid gap-1 border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex min-w-0 items-baseline justify-between gap-3">
        <div className="text-sm font-medium text-soft">{signal.label}</div>
        <div className={`shrink-0 text-sm font-semibold ${toneClass}`}>{signal.value}</div>
      </div>
      <div className="text-sm text-muted">{signal.detail}</div>
    </div>
  );
}

function WeekTimeline({
  rows,
  units,
}: {
  rows: ReturnType<typeof buildWeekTimeline>;
  units: Units;
}) {
  if (rows.length === 0) return <p className="text-sm text-muted">No timeline data for this week.</p>;

  return (
    <div className="overflow-hidden rounded-xl bg-fill">
      <div className="divide-y divide-line sm:hidden">
        {rows.map((row) => {
          const planLabel =
            row.plan.missed > 0
              ? `${row.plan.missed} missed`
              : row.plan.completed > 0
              ? `${row.plan.completed} done`
              : row.plan.pending > 0
              ? `${row.plan.pending} pending`
              : row.plan.skipped > 0
              ? `${row.plan.skipped} skipped`
              : "Open";
          const planClass = row.plan.missed > 0 ? "text-warn" : row.plan.completed > 0 ? "text-good" : "text-muted";
          const volume = row.volume > 0 ? `${formatDisplayWeight(row.volume)} ${weightUnit(units)}` : "0";

          return (
            <div key={row.date} className="grid grid-cols-[3.25rem_minmax(0,1fr)_3.5rem] items-center gap-3 px-3 py-2.5 text-sm">
              <div className="font-medium text-soft">{row.label}</div>
              <div className="min-w-0">
                <div className={`truncate font-medium ${planClass}`}>{planLabel}</div>
                <div className="mt-0.5 truncate text-xs text-faint">
                  {volume}, {row.runs} run{row.runs === 1 ? "" : "s"}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-faint">Load</div>
                <div className="text-sm font-semibold text-soft">{row.load}</div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="hidden sm:block">
        <div className="grid grid-cols-[4.5rem_1fr_1fr_1fr_1fr] border-b border-line px-3 py-2 text-xs text-faint">
          <div>Day</div>
          <div>Plan</div>
          <div>Load</div>
          <div>Volume</div>
          <div>Runs</div>
        </div>
        {rows.map((row) => {
          const planLabel =
            row.plan.missed > 0
              ? `${row.plan.missed} missed`
              : row.plan.completed > 0
              ? `${row.plan.completed} done`
              : row.plan.pending > 0
              ? `${row.plan.pending} pending`
              : row.plan.skipped > 0
              ? `${row.plan.skipped} skipped`
              : "Open";
          const planClass = row.plan.missed > 0 ? "text-warn" : row.plan.completed > 0 ? "text-good" : "text-muted";

          return (
            <div key={row.date} className="grid grid-cols-[4.5rem_1fr_1fr_1fr_1fr] gap-1 border-t border-line px-3 py-2 text-sm first:border-t-0">
              <div className="font-medium text-soft">{row.label}</div>
              <div className={planClass}>{planLabel}</div>
              <div className="text-muted">{row.load}</div>
              <div className="text-muted">{formatDisplayWeight(row.volume)} {row.volume > 0 ? weightUnit(units) : ""}</div>
              <div className="text-muted">{row.runs}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function OverviewTab({
  timeRange,
  units,
  current,
  previous,
  workoutSummary,
  workoutPersonalRecords,
  volumeChartData,
  runningData,
  runChartData,
  bodyChartData,
  trainingLoad,
  advice,
  adherence,
  personalRecords,
  latestLoad,
  tsbInfo,
  trendBadge,
}: Props) {
  const plan = summarizeAdherence(adherence);
  const signals = buildSignals({ current, previous, plan, workoutSummary, workoutPersonalRecords, personalRecords, latestLoad, advice, trendBadge });
  const weekTimeline = timeRange === "week" ? buildWeekTimeline(trainingLoad, volumeChartData, runningData, adherence) : [];
  const loadTimeline = timeRange === "week" ? [] : buildGroupedLoadData(timeRange, trainingLoad);
  const topExercise = workoutSummary.topExercises[0] ?? null;
  const highestVolumePeriod = volumeChartData.reduce<typeof volumeChartData[0] | null>(
    (max, item) => !max || item.volume > max.volume ? item : max, null
  );
  const longestRun = runningData.reduce<typeof runningData[0] | null>(
    (max, item) => !max || (item.distance ?? 0) > (max.distance ?? 0) ? item : max, null
  );
  const allPrs: LatestPersonalRecord[] = [
    ...personalRecords.map((record): LatestPersonalRecord => ({
      startTime: record.startTime,
      recordedAt: record.startTime,
      label: record.effortName,
      detail: `${formatElapsedTime(record.elapsedTime)} on ${formatChartDate(record.date)}`,
    })),
    ...workoutPersonalRecords.map((record): LatestPersonalRecord => ({
      startTime: record.startTime,
      recordedAt: record.setCreatedAt,
      label: record.exerciseName,
      detail: `${formatWeight(record.e1rm, units)} ${weightUnit(units)} e1RM on ${formatChartDate(record.date)}`,
    })),
  ];
  const latestPr = allPrs.reduce<LatestPersonalRecord | null>((latest, record) => {
    if (!latest) return record;
    const startCompare = record.startTime.localeCompare(latest.startTime);
    if (startCompare !== 0) return startCompare > 0 ? record : latest;
    return record.recordedAt.localeCompare(latest.recordedAt) > 0 ? record : latest;
  }, null);

  return (
    <div className="flex flex-col gap-4 sm:gap-4">
      <StatGroup className="grid-cols-2 xl:grid-cols-4">
        <Stat
          size="lg"
          label="Training days"
          value={current.activeDays}
          detail={<StatDetail text={`${current.totalSessions} sessions`} delta={deltaLabel(current.activeDays, previous?.activeDays)} tone={deltaTone(current.activeDays, previous?.activeDays)} />}
        />
        <Stat
          size="lg"
          label="Lifted volume"
          value={current.totalVolume === 0 ? "—" : formatWeight(current.totalVolume, units)}
          unit={current.totalVolume === 0 ? undefined : weightUnit(units)}
          detail={<StatDetail text={`${current.totalSets} sets`} delta={deltaLabel(current.totalVolume, previous?.totalVolume)} tone={deltaTone(current.totalVolume, previous?.totalVolume)} />}
        />
        <Stat
          size="lg"
          label="Run distance"
          value={current.runCount === 0 ? "—" : formatDistance(current.runDistanceKm, units)}
          unit={current.runCount === 0 ? undefined : distanceUnit(units)}
          detail={<StatDetail text={`${current.runCount} run${current.runCount === 1 ? "" : "s"}`} delta={deltaLabel(current.runDistanceKm, previous?.runDistanceKm)} tone={deltaTone(current.runDistanceKm, previous?.runDistanceKm)} />}
        />
        <Stat
          size="lg"
          label="Body weight"
          value={current.bodyWeight === null ? "—" : formatWeight(current.bodyWeight, units)}
          unit={current.bodyWeight === null ? undefined : weightUnit(units)}
          detail={current.bodyWeightDelta === null
            ? "No weigh-ins"
            : `${current.bodyWeightDelta > 0 ? "+" : ""}${formatWeight(current.bodyWeightDelta, units)} ${weightUnit(units)} in this range`}
        />
      </StatGroup>

      <div className="grid gap-4 sm:gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(20rem,0.65fr)]">
        <section className="card p-5">
          <SectionHeader
            title="Workload"
            detail={timeRange === "week" ? "Day by day" : "Training load over time"}
          />
          <div className="mt-4">
            {timeRange === "week" ? (
              <WeekTimeline rows={weekTimeline} units={units} />
            ) : loadTimeline.length > 0 ? (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={loadTimeline}>
                    <CartesianGrid {...CHART_GRID_PROPS} />
                    <XAxis dataKey="period" tick={CHART_TICK} tickLine={false} tickFormatter={formatChartDate} />
                    <YAxis hide />
                    <Tooltip {...CHART_TOOLTIP_PROPS} formatter={(v) => [v, "Training Load"]} />
                    <Bar maxBarSize={36} dataKey="load" fill="var(--accent)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <EmptyChart label="No training load data for this range." />
            )}
          </div>
        </section>

        <section className="card p-5">
          <SectionHeader title="What changed" />
          <div className="mt-4">
            {signals.length > 0 ? signals.map((signal) => <SignalRow key={`${signal.label}-${signal.detail}`} signal={signal} />) : (
              <p className="text-sm text-muted">No notable changes for this range.</p>
            )}
          </div>
        </section>
      </div>

      <section className="card p-5">
        <SectionHeader title="Training areas" />
        <div className="mt-4">
          <DomainRow
            label="Strength"
            detail={`${current.workoutSessions} workouts, ${current.totalSets} sets`}
            value={`${formatWeight(current.totalVolume, units)} ${weightUnit(units)}`}
          >
            {volumeChartData.length > 0 ? (
              <div className="h-24">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={volumeChartData}>
                    <XAxis dataKey="period" hide />
                    <YAxis hide />
                    <Tooltip {...CHART_TOOLTIP_PROPS} formatter={(v) => [`${v} ${weightUnit(units)}`, "Volume"]} />
                    <Bar maxBarSize={36} dataKey="volume" fill="var(--accent)" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : <EmptyChart label="No strength volume." />}
          </DomainRow>

          <DomainRow
            label="Running"
            detail={`${current.runCount} runs, best pace ${current.bestPace ? formatPace(current.bestPace, units) : "—"}`}
            value={`${formatDistance(current.runDistanceKm, units)} ${distanceUnit(units)}`}
          >
            {runChartData.length > 0 ? (
              <div className="h-24">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={runChartData}>
                    <XAxis dataKey="date" hide />
                    <YAxis hide />
                    <Tooltip {...CHART_TOOLTIP_PROPS} formatter={(v) => [`${v} ${distanceUnit(units)}`, "Distance"]} />
                    <Bar maxBarSize={36} dataKey="dist" fill="var(--accent)" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : <EmptyChart label="No runs." />}
          </DomainRow>

          <DomainRow
            label="Body"
            detail={`${current.weighIns} weigh-ins, ${trendBadge.label.toLowerCase()}`}
            value={current.bodyWeight === null ? "—" : `${formatWeight(current.bodyWeight, units)} ${weightUnit(units)}`}
          >
            {bodyChartData.length > 0 ? (
              <div className="h-24">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={bodyChartData}>
                    <XAxis dataKey="date" hide />
                    <YAxis hide domain={["dataMin - 1", "dataMax + 1"]} />
                    <Tooltip {...CHART_LINE_TOOLTIP_PROPS} />
                    <Line type="monotone" dataKey="rolling" stroke="var(--accent)" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : <EmptyChart label="No weigh-ins." />}
          </DomainRow>

          <DomainRow
            label="Load and plan"
            detail={`${tsbInfo ? `${tsbInfo.label}, ` : ""}${plan.completed} of ${plan.planned} planned sessions done`}
            value={latestLoad ? `TSB ${latestLoad.tsb}` : "—"}
          >
            {trainingLoad.length > 0 ? (
              <div className="h-24">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trainingLoad}>
                    <XAxis dataKey="date" hide />
                    <YAxis hide />
                    <Tooltip {...CHART_LINE_TOOLTIP_PROPS} formatter={(v) => [v, "Form (TSB)"]} />
                    <Line type="monotone" dataKey="tsb" stroke="var(--accent)" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : <EmptyChart label="No load data." />}
          </DomainRow>
        </div>
      </section>

      <section className="card p-5">
        <SectionHeader title="Highlights" />
        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 xl:grid-cols-4">
          <NotableItem
            label="Top exercise"
            value={topExercise?.name ?? "—"}
            detail={topExercise ? `${formatWeight(topExercise.volume, units)} ${weightUnit(units)}, ${topExercise.sets} sets` : "No strength volume"}
          />
          <NotableItem
            label="Highest volume"
            value={highestVolumePeriod ? formatChartDate(highestVolumePeriod.period) : "—"}
            detail={highestVolumePeriod ? `${formatDisplayWeight(highestVolumePeriod.volume)} ${weightUnit(units)}` : "No volume chart data"}
          />
          <NotableItem
            label="Longest run"
            value={longestRun?.distance ? `${formatDistance(longestRun.distance / 1000, units)} ${distanceUnit(units)}` : "—"}
            detail={longestRun ? formatChartDate(longestRun.date) : "No runs"}
          />
          <NotableItem
            label="Latest PR"
            value={latestPr?.label ?? "—"}
            detail={latestPr?.detail ?? "No PRs in range"}
          />
        </div>
      </section>
    </div>
  );
}
