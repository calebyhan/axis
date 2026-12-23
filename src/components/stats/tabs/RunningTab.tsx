"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { CHART_LINE_TOOLTIP_PROPS, CHART_TOOLTIP_PROPS, CHART_GRID_PROPS, CHART_TICK, formatChartDate } from "@/components/stats/chartTheme";
import RunningPredictions from "./RunningPredictions";
import { Select } from "@/components/ui/Select";
import { distanceUnit, formatDistance, formatPace } from "@/lib/units";
import { Stat } from "@/components/ui/Stat";
import type { PredictionData } from "@/components/stats/StatsClient";
import type { Units } from "@/types";


interface Props {
  runChartData: { date: string; dist: number }[];
  pacesWithData: { date: string; avg_pace: number | null }[];
  sufferChartData: { date: string; suffer: number | null }[];
  hrChartData: { date: string; hr: number | null }[];
  totalDistanceKm: number;
  runCount: number;
  bestPace: number | null;
  avgHR: number | null;
  personalRecords: RunningPersonalRecord[];
  predictionData: PredictionData;
  units: Units;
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

const BEST_EFFORT_ORDER = [
  "400m", "1/2 mile", "1k", "1 mile", "2 mile", "5k", "10k",
  "15k", "10 mile", "20k", "Half-Marathon", "Marathon",
];

function effortSortValue(name: string): number {
  const index = BEST_EFFORT_ORDER.indexOf(name);
  return index === -1 ? BEST_EFFORT_ORDER.length : index;
}

function formatElapsedTime(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = Math.round(secs % 60);
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
}

export default function RunningTab({
  runChartData,
  pacesWithData,
  sufferChartData,
  hrChartData,
  totalDistanceKm,
  runCount,
  bestPace,
  avgHR,
  personalRecords,
  predictionData,
  units,
}: Props) {
  const [prFilter, setPrFilter] = useState("all");
  const prFilterOptions = useMemo(() => {
    const effortNames = Array.from(new Set(personalRecords.map((record) => record.effortName)));
    effortNames.sort((a, b) => {
      const orderDelta = effortSortValue(a) - effortSortValue(b);
      return orderDelta === 0 ? a.localeCompare(b) : orderDelta;
    });
    return [
      { value: "all", label: "All PRs" },
      ...effortNames.map((name) => ({ value: name, label: name })),
    ];
  }, [personalRecords]);
  const activePrFilter = prFilterOptions.some((option) => option.value === prFilter) ? prFilter : "all";
  const filteredPersonalRecords = useMemo(() => {
    const records = activePrFilter === "all"
      ? personalRecords
      : personalRecords.filter((record) => record.effortName === activePrFilter);

    return records.toSorted((a, b) => {
      const effortDelta = effortSortValue(a.effortName) - effortSortValue(b.effortName);
      if (effortDelta !== 0) return effortDelta;
      return a.startTime.localeCompare(b.startTime);
    });
  }, [personalRecords, activePrFilter]);

  return (
    <div className="flex flex-col gap-4">
      <RunningPredictions predictionData={predictionData} units={units} />

      <div className="card grid gap-x-4 gap-y-5 p-5 grid-cols-2 sm:grid-cols-4">
        <Stat
          label="Distance"
          unit={distanceUnit(units)}
          value={runCount === 0 ? "—" : formatDistance(totalDistanceKm, units)}
        />
        <Stat label="Runs" value={String(runCount)} />
        <Stat label="Best pace" value={bestPace ? formatPace(bestPace, units) : "—"} />
        <Stat label="Avg HR" value={avgHR ?? "—"} unit={avgHR ? "bpm" : undefined} />
      </div>

      <div className="card p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="section-title">Personal records</h3>
            <p className="mt-1 text-xs text-muted">
              {personalRecords.length > 0
                ? `${personalRecords.length} PR${personalRecords.length === 1 ? "" : "s"}`
                : "No PRs for this period."}
            </p>
          </div>
          {personalRecords.length > 0 && (
            <div className="w-full sm:w-44">
              <Select
                value={activePrFilter}
                options={prFilterOptions}
                onChange={setPrFilter}
                placeholder="All PRs"
                showEmptyOption={false}
                ariaLabel="Personal record filter"
              />
            </div>
          )}
        </div>
        {filteredPersonalRecords.length > 0 && (
          <div className="divide-y divide-line">
            {filteredPersonalRecords.map((record) => {
              const pace = record.distance > 0 ? record.elapsedTime / (record.distance / 1000) : null;
              return (
                <Link
                  key={`${record.activityId}-${record.effortName}`}
                  href={`/activity/${record.activityId}`}
                  className="-mx-2 grid grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-fill first:pt-2 last:pb-3"
                  aria-label={`View ${record.effortName} PR activity`}
                >
                  <div className="min-w-0">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="rounded-full bg-warn-fill px-2 py-0.5 text-xs font-medium text-warn">
                        PR
                      </span>
                      <span className="truncate text-[0.9375rem] font-semibold">{record.effortName}</span>
                    </div>
                    <div className="mt-1 truncate text-xs text-muted">
                      {formatChartDate(record.date)}{record.activityName ? `, ${record.activityName}` : ""}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="figure text-xl">{formatElapsedTime(record.elapsedTime)}</div>
                    <div className="text-xs text-muted">{pace ? formatPace(pace, units) : "—"}</div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      <div className="mobile-landscape-stack lg:grid lg:grid-cols-2 lg:gap-4 flex flex-col gap-4">
      <div className="card p-5">
        <h3 className="section-title mb-4">Distance ({distanceUnit(units)})</h3>
        {runCount === 0 ? (
          <p className="text-muted text-sm">No runs for this period.</p>
        ) : (
          <div className="h-40">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={runChartData}>
                <CartesianGrid {...CHART_GRID_PROPS} />
                <XAxis dataKey="date" tick={CHART_TICK} tickLine={false} tickFormatter={formatChartDate} />
                <YAxis tick={CHART_TICK} tickLine={false} axisLine={false} />
                <Tooltip
                  {...CHART_TOOLTIP_PROPS}
                  formatter={(v) => [`${v} ${distanceUnit(units)}`, "Distance"]}
                />
                <Bar maxBarSize={36} dataKey="dist" fill="var(--accent)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {pacesWithData.length > 0 && (
        <div className="card p-5">
          <h3 className="section-title mb-4">Pace</h3>
          <div className="h-40">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={pacesWithData.map((r) => ({
                  date: r.date,
                  pace: r.avg_pace,
                }))}
              >
                <CartesianGrid {...CHART_GRID_PROPS} />
                <XAxis dataKey="date" tick={CHART_TICK} tickLine={false} tickFormatter={formatChartDate} />
                <YAxis
                  tick={CHART_TICK}
                  tickLine={false}
                  axisLine={false}
                  reversed
                  tickFormatter={(v) => formatPace(v, units)}
                />
                <Tooltip
                  {...CHART_LINE_TOOLTIP_PROPS}
                  formatter={(v) => [formatPace(v as number, units), "Pace"]}
                />
                <Line
                  type="monotone"
                  dataKey="pace"
                  stroke="var(--accent)"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {sufferChartData.length > 0 && (
        <div className="card p-5">
          <h3 className="section-title mb-4">Suffer score</h3>
          <div className="h-40">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sufferChartData}>
                <CartesianGrid {...CHART_GRID_PROPS} />
                <XAxis dataKey="date" tick={CHART_TICK} tickLine={false} tickFormatter={formatChartDate} />
                <YAxis
                  tick={CHART_TICK}
                  tickLine={false}
                  axisLine={false}
                  domain={[0, 200]}
                />
                <Tooltip {...CHART_TOOLTIP_PROPS} formatter={(v) => [v, "Suffer score"]} />
                <Bar maxBarSize={36} dataKey="suffer" fill="var(--accent)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {hrChartData.length > 0 && (
        <div className="card p-5">
          <h3 className="section-title mb-4">Average heart rate</h3>
          <div className="h-40">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={hrChartData}>
                <CartesianGrid {...CHART_GRID_PROPS} />
                <XAxis dataKey="date" tick={CHART_TICK} tickLine={false} tickFormatter={formatChartDate} />
                <YAxis
                  tick={CHART_TICK}
                  tickLine={false}
                  axisLine={false}
                  domain={["auto", "auto"]}
                />
                <Tooltip {...CHART_LINE_TOOLTIP_PROPS} formatter={(v) => [`${v} bpm`, "Avg HR"]} />
                <Line
                  type="monotone"
                  dataKey="hr"
                  stroke="var(--accent)"
                  strokeWidth={2}
                  dot={{ r: 3, fill: "#ef4444" }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
