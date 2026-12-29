"use client";

import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CHART_LINE_TOOLTIP_PROPS, CHART_SECONDARY, CHART_TICK } from "@/components/stats/chartTheme";
import type { E1RMTrendPoint } from "@/lib/e1rm-trend";
import { formatZonedDate } from "@/lib/time-zone";
import { kgToDisplayWeight, weightUnit } from "@/lib/units";
import type { Units } from "@/types";

const YEAR_MS = 365 * 86_400_000;

interface Props {
  points: E1RMTrendPoint[];
  units: Units;
  timeZone: string;
  className?: string;
}

/** A dot per session, spaced by date, and a line for the trend. */
export function E1RMTrendChart({ points, units, timeZone, className = "h-32" }: Props) {
  const unit = weightUnit(units);
  const hasTrend = points.some((point) => point.trend !== null);
  const spansYears = points[points.length - 1].time - points[0].time > YEAR_MS;

  function tickLabel(time: number) {
    return formatZonedDate(new Date(time), timeZone, spansYears ? { month: "short", year: "2-digit" } : { month: "short", day: "numeric" });
  }

  return (
    <div>
      <div className={className}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: 16, left: 16, bottom: 0 }}>
            <XAxis
              dataKey="time"
              type="number"
              scale="time"
              domain={["dataMin", "dataMax"]}
              tick={CHART_TICK}
              tickLine={false}
              axisLine={false}
              tickFormatter={tickLabel}
              minTickGap={32}
            />
            <YAxis hide domain={["dataMin - 2", "dataMax + 2"]} />
            <Tooltip
              {...CHART_LINE_TOOLTIP_PROPS}
              labelFormatter={(time) => formatZonedDate(new Date(Number(time)), timeZone, { month: "short", day: "numeric", year: "numeric" })}
              formatter={(value: number, name: string) => [`${kgToDisplayWeight(value, units).toFixed(1)} ${unit}`, name]}
            />
            <Line
              dataKey="e1rm"
              name="Session"
              stroke="none"
              dot={{ r: 3, fill: CHART_SECONDARY, fillOpacity: 0.55, strokeWidth: 0 }}
              activeDot={{ r: 5, fill: CHART_SECONDARY, strokeWidth: 0 }}
              isAnimationActive={false}
            />
            <Line
              dataKey="trend"
              name="Trend"
              type="monotone"
              stroke="var(--accent)"
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-[#D4D4D4]/55" />
          Session
        </span>
        {hasTrend && (
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-0.5 w-3 rounded-full bg-accent" />
            Trend, best 3 of the last 5
          </span>
        )}
      </div>
    </div>
  );
}
