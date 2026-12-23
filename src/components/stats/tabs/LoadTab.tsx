"use client";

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
  ReferenceLine,
} from "recharts";
import { CHART_SECONDARY, CHART_LINE_TOOLTIP_PROPS, CHART_TOOLTIP_PROPS, CHART_GRID_PROPS, CHART_TICK, formatChartDate } from "@/components/stats/chartTheme";
import { Stat } from "@/components/ui/Stat";
import type { TrainingLoadPoint } from "@/lib/training-load";


interface Props {
  trainingLoad: TrainingLoadPoint[];
  latestLoad: TrainingLoadPoint | null;
  tsbInfo: { label: string; color: string } | null;
}

export default function LoadTab({ trainingLoad, latestLoad, tsbInfo }: Props) {
  return (
    <div className="flex flex-col gap-4">
      {latestLoad && tsbInfo && (
        <div className="card grid gap-x-4 gap-y-5 p-5 grid-cols-3">
          <Stat label="Fitness (CTL)" value={String(latestLoad.ctl)} />
          <Stat label="Fatigue (ATL)" value={String(latestLoad.atl)} />
          <Stat
            label="Form (TSB)"
            value={`${latestLoad.tsb > 0 ? "+" : ""}${latestLoad.tsb}`}
            detail={<span className={tsbInfo.color}>{tsbInfo.label}</span>}
          />
        </div>
      )}

      {trainingLoad.length === 0 ? (
        <div className="card p-5">
          <p className="text-muted text-sm">No training data for this range.</p>
        </div>
      ) : (
        <>
          <div className="card p-5">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="section-title">Fitness and fatigue</h3>
              <div className="flex gap-4 text-[0.8125rem] text-muted">
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 bg-accent" aria-hidden="true" />Fitness</span>
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 bg-[#D4D4D4]" aria-hidden="true" />Fatigue</span>
              </div>
            </div>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trainingLoad}>
                  <CartesianGrid {...CHART_GRID_PROPS} />
                  <XAxis dataKey="date" tick={CHART_TICK} tickLine={false} tickFormatter={formatChartDate} />
                  <YAxis tick={CHART_TICK} tickLine={false} axisLine={false} />
                  <Tooltip
                    {...CHART_LINE_TOOLTIP_PROPS}
                    formatter={(v, name) => [
                      v,
                      name === "ctl" ? "Fitness (CTL)" : name === "atl" ? "Fatigue (ATL)" : name,
                    ]}
                  />
                  <Line type="monotone" dataKey="ctl" stroke="var(--accent)" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="atl" stroke={CHART_SECONDARY} strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between mb-1">
              <h3 className="section-title">Form (TSB)</h3>
              <span className="text-xs text-muted">Above zero is fresher</span>
            </div>
            <div className="h-40">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trainingLoad}>
                  <CartesianGrid {...CHART_GRID_PROPS} />
                  <XAxis dataKey="date" tick={CHART_TICK} tickLine={false} tickFormatter={formatChartDate} />
                  <YAxis tick={CHART_TICK} tickLine={false} axisLine={false} />
                  <ReferenceLine y={0} stroke="rgba(255,255,255,0.25)" strokeDasharray="4 4" />
                  <ReferenceLine y={5} stroke="var(--good)" strokeDasharray="3 6" strokeOpacity={0.4} />
                  <ReferenceLine y={-10} stroke="var(--warn)" strokeDasharray="3 6" strokeOpacity={0.4} />
                  <Tooltip {...CHART_LINE_TOOLTIP_PROPS} formatter={(v) => [v, "Form (TSB)"]} />
                  <Line type="monotone" dataKey="tsb" stroke="var(--accent)" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted">
              <span className="text-good">Above 5: fresh</span>
              <span className="text-soft">−10 to 5: neutral</span>
              <span className="text-warn">−30 to −10: fatigued</span>
              <span className="text-bad">Below −30: overreaching</span>
            </div>
          </div>

          <div className="card p-5">
            <h3 className="section-title mb-4">Daily training load</h3>
            <div className="h-36">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trainingLoad}>
                  <CartesianGrid {...CHART_GRID_PROPS} />
                  <XAxis dataKey="date" tick={CHART_TICK} tickLine={false} tickFormatter={formatChartDate} />
                  <YAxis tick={CHART_TICK} tickLine={false} axisLine={false} />
                  <Tooltip {...CHART_TOOLTIP_PROPS} formatter={(v) => [v, "Daily TL"]} />
                  <Bar maxBarSize={36} dataKey="dailyTL" fill="var(--accent)" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
