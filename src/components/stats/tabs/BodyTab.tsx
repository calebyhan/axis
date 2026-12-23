"use client";

import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { CHART_LINE_TOOLTIP_PROPS, CHART_GRID_PROPS, CHART_TICK, formatChartDate } from "@/components/stats/chartTheme";
import { weightUnit, formatWeight } from "@/lib/units";
import { Stat } from "@/components/ui/Stat";
import type { Units } from "@/types";


interface Props {
  bodyChartData: { date: string; body_weight: number; rolling: number }[];
  convertedBodyData: { date: string; body_weight: number }[];
  initialBodyData: { date: string; body_weight: number }[];
  trendBadge: { label: string; color: string };
  currentWeight: number | null;
  weightDelta: number | null;
  minWeight: number | null;
  maxWeight: number | null;
  units: Units;
  onEditWeighIn: (date: string) => void;
}

export default function BodyTab({
  bodyChartData,
  convertedBodyData,
  initialBodyData,
  trendBadge,
  currentWeight,
  weightDelta,
  minWeight,
  maxWeight,
  units,
  onEditWeighIn,
}: Props) {
  return (
    <div className="flex flex-col gap-4">
      {convertedBodyData.length > 0 && (
        <div className="card grid grid-cols-2 gap-x-4 gap-y-5 p-5 sm:grid-cols-3">
          <Stat label="Current" value={currentWeight !== null ? formatWeight(currentWeight, units) : "—"} unit={weightUnit(units)} />
          <Stat
            label="Change"
            value={weightDelta !== null ? `${weightDelta > 0 ? "+" : weightDelta < 0 ? "−" : ""}${formatWeight(Math.abs(weightDelta), units)}` : "—"}
            unit={weightUnit(units)}
          />
          <Stat
            label="Range"
            value={
              minWeight !== null && maxWeight !== null
                ? `${formatWeight(minWeight, units)}–${formatWeight(maxWeight, units)}`
                : "—"
            }
          />
        </div>
      )}

      <div className="mobile-landscape-stack lg:grid lg:grid-cols-2 lg:gap-4 flex flex-col gap-4">
        <div className="card p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="section-title">Body weight ({weightUnit(units)})</h3>
            <span className={`text-xs font-medium ${trendBadge.color}`}>{trendBadge.label}</span>
          </div>
          {initialBodyData.length === 0 ? (
            <p className="text-muted text-sm">No weigh-ins for this period.</p>
          ) : (
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={bodyChartData}>
                  <CartesianGrid {...CHART_GRID_PROPS} />
                  <XAxis dataKey="date" tick={CHART_TICK} tickLine={false} tickFormatter={formatChartDate} />
                  <YAxis
                    tick={CHART_TICK}
                    tickLine={false}
                    axisLine={false}
                    domain={["auto", "auto"]}
                  />
                  <Tooltip {...CHART_LINE_TOOLTIP_PROPS} />
                  <Line
                    type="monotone"
                    dataKey="body_weight"
                    stroke="rgba(255,255,255,0.25)"
                    strokeWidth={1}
                    dot={{ r: 2, fill: "#555" }}
                  />
                  <Line
                    type="monotone"
                    dataKey="rolling"
                    stroke="var(--accent)"
                    strokeWidth={2}
                    dot={false}
                    name="7-day avg"
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {initialBodyData.length > 0 && (
          <div className="card p-5">
            <h3 className="section-title mb-2">Recent weigh-ins</h3>
            <div className="-mx-5 -mb-5 divide-y divide-line overflow-hidden rounded-b-2xl">
              {[...initialBodyData].reverse().slice(0, 10).map((d) => (
                <button
                  key={d.date}
                  type="button"
                  onClick={() => onEditWeighIn(d.date)}
                  aria-label={`Edit weigh-in for ${d.date}`}
                  className="row-hover flex w-full min-w-0 items-center justify-between gap-3 px-5 py-2.5 text-left text-[0.9375rem]"
                >
                  <span className="text-muted">{formatChartDate(d.date)}</span>
                  <span className="shrink-0 font-medium tabular-nums">
                    {formatWeight(d.body_weight, units)} {weightUnit(units)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
