"use client";

import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { classifyTrend } from "@/lib/body-weight-trend";
import { dateKeyToLocalDate } from "@/lib/time-zone";
import { formatDistance } from "@/lib/units";
import { useState } from "react";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet, SheetBody } from "@/components/ui/Sheet";
import type { HistoricalPlanCalendarData, StatsOverviewSnapshot, TrainingAdvice, WorkoutPersonalRecord } from "@/lib/queries/stats";
import type { TimeRange } from "@/lib/stats-ranges";
import type { StrengthBalanceSummary } from "@/lib/strength-balance";
import type { TrainingLoadPoint } from "@/lib/training-load";
import type { AdherenceWeek } from "@/lib/adherence";
import type { HRZone } from "@/lib/hr-zones";
import type { PaceZone } from "@/lib/pace-zones";
import type { BestEffort, MuscleGroup, MuscleHeatmapDetails, Units } from "@/types";

type Tab = "overview" | "workout" | "running" | "body" | "load" | "plan";

const TIME_RANGES: { label: string; value: TimeRange }[] = [
  { label: "Week", value: "week" },
  { label: "Month", value: "month" },
  { label: "Year", value: "year" },
  { label: "All", value: "all" },
];

const TABS: { label: string; value: Tab }[] = [
  { label: "Overview", value: "overview" },
  { label: "Workout", value: "workout" },
  { label: "Running", value: "running" },
  { label: "Body", value: "body" },
  { label: "Load", value: "load" },
  { label: "Plan", value: "plan" },
];

const TabLoading = () => (
  <div className="flex flex-col gap-4" role="status" aria-label="Loading">
    <div className="card h-28 animate-pulse" />
    <div className="card h-64 animate-pulse" />
  </div>
);

const OverviewTab = dynamic(() => import("./tabs/OverviewTab"), { ssr: false, loading: TabLoading });
const WorkoutTab = dynamic(() => import("./tabs/WorkoutTab"), { ssr: false, loading: TabLoading });
const RunningTab = dynamic(() => import("./tabs/RunningTab"), { ssr: false, loading: TabLoading });
const BodyTab = dynamic(() => import("./tabs/BodyTab"), { ssr: false, loading: TabLoading });
const LoadTab = dynamic(() => import("./tabs/LoadTab"), { ssr: false, loading: TabLoading });
const PlanTab = dynamic(() => import("./tabs/PlanTab"), { ssr: false, loading: TabLoading });
const LogWeightForm = dynamic(
  () => import("@/components/log/LogWeightForm").then((module) => module.LogWeightForm),
  { ssr: false, loading: TabLoading }
);

interface WorkoutSummary {
  sessionCount: number;
  totalSets: number;
  totalVolume: number;
  topExercises: { id: string; name: string; volume: number; sets: number }[];
  muscleCoverage: Partial<Record<MuscleGroup, number>>;
  muscleDetails: MuscleHeatmapDetails;
  strengthBalance: StrengthBalanceSummary;
}

export interface PredictionData {
  activities: {
    id: string;
    name: string | null;
    start_time: string;
    distance: number | null;
    duration: number | null;
    avg_pace: number | null;
    avg_heartrate: number | null;
    max_heartrate: number | null;
    suffer_score: number | null;
    best_efforts: BestEffort[] | null;
  }[];
  hrZones: HRZone[];
  paceZones: PaceZone[] | null;
  maxHeartRate: number;
  maxHeartRateSources: { profile: number; observed: number };
}

interface Props {
  timeRange: TimeRange;
  initialVolumeData: { period: string; volume: number }[];
  initialRunningData: {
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
  }[];
  initialBodyData: { date: string; body_weight: number }[];
  workoutSummary: WorkoutSummary;
  workoutPersonalRecords: WorkoutPersonalRecord[];
  trainingLoad: TrainingLoadPoint[];
  advice: TrainingAdvice;
  adherence: AdherenceWeek[];
  planCalendarData: HistoricalPlanCalendarData;
  previousOverview: StatsOverviewSnapshot | null;
  predictionData: PredictionData;
  units: Units;
}

function tsbStatus(tsb: number): { label: string; color: string } {
  if (tsb > 5) return { label: "Fresh", color: "text-good" };
  if (tsb > -10) return { label: "Neutral", color: "text-soft" };
  if (tsb > -30) return { label: "Fatigued", color: "text-warn" };
  return { label: "Overreaching", color: "text-bad" };
}

function computeRolling(data: { date: string; body_weight: number }[], window = 7) {
  return data.map((d, i) => {
    const start = Math.max(0, i - window + 1);
    const slice = data.slice(start, i + 1);
    const avg = slice.reduce((s, x) => s + x.body_weight, 0) / slice.length;
    return { ...d, rolling: Math.round(avg * 10) / 10 };
  });
}

export function StatsClient({
  timeRange,
  initialVolumeData,
  initialRunningData,
  initialBodyData,
  workoutSummary,
  workoutPersonalRecords,
  trainingLoad,
  advice,
  adherence,
  planCalendarData,
  previousOverview,
  predictionData,
  units,
}: Props) {
  const { push, refresh } = useRouter();
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [editingBodyDate, setEditingBodyDate] = useState<string | null>(null);

  // ── Workout ───────────────────────────────────────────────────────────────
  const volumeChartData = initialVolumeData.map((d) => ({
    ...d,
    volume: units === "imperial" ? Math.round(d.volume * 2.20462) : d.volume,
  }));

  // ── Running ───────────────────────────────────────────────────────────────
  const totalDistanceKm = initialRunningData.reduce((s, r) => s + (r.distance ?? 0), 0) / 1000;
  const runCount = initialRunningData.length;
  const pacesWithData = initialRunningData.filter((r) => r.avg_pace);
  const bestPace = pacesWithData.length > 0 ? Math.min(...pacesWithData.map((r) => r.avg_pace!)) : null;
  const hrsWithData = initialRunningData.filter((r) => r.avg_heartrate);
  const avgHR =
    hrsWithData.length > 0
      ? Math.round(hrsWithData.reduce((s, r) => s + r.avg_heartrate!, 0) / hrsWithData.length)
      : null;
  const runChartData = initialRunningData.map((r) => ({
    date: r.date,
    dist: parseFloat(formatDistance(r.distance ? r.distance / 1000 : 0, units)),
  }));
  const sufferChartData = initialRunningData
    .filter((r) => r.suffer_score != null)
    .map((r) => ({ date: r.date, suffer: r.suffer_score }));
  const hrChartData = initialRunningData
    .flatMap((r) => r.avg_heartrate != null ? [{ date: r.date, hr: r.avg_heartrate as number | null }] : []);
  const personalRecords = initialRunningData.flatMap((r) =>
    (r.best_efforts ?? []).flatMap((effort) => effort.pr_rank === 1 ? [{
      activityId: r.id,
      activityName: r.name,
      startTime: r.start_time,
      date: r.date,
      effortName: effort.name,
      elapsedTime: effort.elapsed_time,
      distance: effort.distance,
    }] : [])
  );

  // ── Body ──────────────────────────────────────────────────────────────────
  const convertedBodyData = initialBodyData.map((d) => ({
    ...d,
    body_weight: units === "imperial" ? Math.round(d.body_weight * 2.20462 * 10) / 10 : d.body_weight,
  }));
  const bodyChartData = computeRolling(convertedBodyData);
  const trend = classifyTrend(
    initialBodyData.map((d) => ({ date: dateKeyToLocalDate(d.date), weight: d.body_weight }))
  );
  const trendBadge = {
    gaining: { label: "Gaining", color: "text-soft" },
    maintaining: { label: "Maintaining", color: "text-soft" },
    losing: { label: "Losing", color: "text-soft" },
  }[trend];
  const currentWeight = initialBodyData.length > 0 ? initialBodyData[initialBodyData.length - 1].body_weight : null;
  const firstWeight = initialBodyData.length > 0 ? initialBodyData[0].body_weight : null;
  const weightDelta = currentWeight !== null && firstWeight !== null ? currentWeight - firstWeight : null;
  const minWeight = initialBodyData.length > 0 ? Math.min(...initialBodyData.map((d) => d.body_weight)) : null;
  const maxWeight = initialBodyData.length > 0 ? Math.max(...initialBodyData.map((d) => d.body_weight)) : null;

  // ── Load ──────────────────────────────────────────────────────────────────
  const latestLoad = trainingLoad.length > 0 ? trainingLoad[trainingLoad.length - 1] : null;
  const tsbInfo = latestLoad ? tsbStatus(latestLoad.tsb) : null;
  const activeDays = trainingLoad.filter((point) => point.dailyTL > 0).length;
  const currentOverview: StatsOverviewSnapshot = {
    activeDays,
    totalSessions: workoutSummary.sessionCount + runCount,
    workoutSessions: workoutSummary.sessionCount,
    totalSets: workoutSummary.totalSets,
    totalVolume: workoutSummary.totalVolume,
    runDistanceKm: totalDistanceKm,
    runCount,
    bestPace,
    avgHR,
    bodyWeight: currentWeight,
    bodyWeightDelta: weightDelta,
    weighIns: initialBodyData.length,
  };

  return (
    <div className="flex flex-col gap-5">
      <Segmented
        ariaLabel="Stats time range"
        options={TIME_RANGES}
        value={timeRange}
        onChange={(range) => push(`/stats?range=${range}`)}
        className="sm:max-w-sm"
      />

      <div className="flex gap-2 overflow-x-auto sm:gap-6 overflow-y-hidden overscroll-x-contain touch-pan-x border-b border-line" role="tablist" aria-label="Stats sections">
        {TABS.map((t, index) => (
          <button
            key={t.value}
            id={`stats-tab-${t.value}`}
            type="button"
            role="tab"
            aria-selected={activeTab === t.value}
            aria-controls={`stats-panel-${t.value}`}
            tabIndex={activeTab === t.value ? 0 : -1}
            onClick={() => setActiveTab(t.value)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
              event.preventDefault();
              const delta = event.key === "ArrowRight" ? 1 : -1;
              const nextIndex = (index + delta + TABS.length) % TABS.length;
              setActiveTab(TABS[nextIndex].value);
            }}
            className={`shrink-0 border-b-2 pb-2 text-[0.9375rem] font-medium transition-colors -mb-px ${
              activeTab === t.value ? "border-white text-white" : "border-transparent text-muted"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={`stats-panel-${activeTab}`}
        aria-labelledby={`stats-tab-${activeTab}`}
        className="min-w-0"
      >
        {activeTab === "overview" && (
          <OverviewTab
            timeRange={timeRange}
            units={units}
            current={currentOverview}
            previous={previousOverview}
            workoutSummary={workoutSummary}
            workoutPersonalRecords={workoutPersonalRecords}
            volumeChartData={volumeChartData}
            runningData={initialRunningData}
            runChartData={runChartData}
            bodyChartData={bodyChartData}
            trainingLoad={trainingLoad}
            advice={advice}
            adherence={adherence}
            personalRecords={personalRecords}
            latestLoad={latestLoad}
            tsbInfo={tsbInfo}
            trendBadge={trendBadge}
          />
        )}
        {activeTab === "workout" && (
          <WorkoutTab workoutSummary={workoutSummary} volumeChartData={volumeChartData} stalledLifts={advice.stalledLifts} timeRange={timeRange} units={units} />
        )}
        {activeTab === "running" && (
          <RunningTab
            runChartData={runChartData}
            pacesWithData={pacesWithData}
            sufferChartData={sufferChartData}
            hrChartData={hrChartData}
            totalDistanceKm={totalDistanceKm}
            runCount={runCount}
            bestPace={bestPace}
            avgHR={avgHR}
            personalRecords={personalRecords}
            predictionData={predictionData}
            units={units}
          />
        )}
        {activeTab === "body" && (
          <BodyTab
            bodyChartData={bodyChartData}
            convertedBodyData={convertedBodyData}
            initialBodyData={initialBodyData}
            trendBadge={trendBadge}
            currentWeight={currentWeight}
            weightDelta={weightDelta}
            minWeight={minWeight}
            maxWeight={maxWeight}
            units={units}
            onEditWeighIn={setEditingBodyDate}
          />
        )}
        {activeTab === "load" && (
          <LoadTab trainingLoad={trainingLoad} latestLoad={latestLoad} tsbInfo={tsbInfo} />
        )}
        {activeTab === "plan" && (
          <PlanTab adherence={adherence} planCalendarData={planCalendarData} timeRange={timeRange} volumeRecommendation={advice.volume} />
        )}
      </div>

      {editingBodyDate && (
        <Sheet titleId="edit-weight-title" title="Body weight" closeLabel="Close body weight editor" onClose={() => setEditingBodyDate(null)}>
          <SheetBody>
            <LogWeightForm
              onSave={() => {
                setEditingBodyDate(null);
                refresh();
              }}
              units={units}
              initialDate={editingBodyDate}
            />
          </SheetBody>
        </Sheet>
      )}
    </div>
  );
}
