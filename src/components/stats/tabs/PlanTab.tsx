"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { CalendarMonth } from "@/components/calendar/CalendarMonth";
import { CHART_TOOLTIP_PROPS, CHART_GRID_PROPS, CHART_TICK, formatChartDate } from "@/components/stats/chartTheme";
import { buildCalendarActiveDays } from "@/lib/calendar";
import { Stat } from "@/components/ui/Stat";
import type { AdherenceWeek } from "@/lib/adherence";
import { dateKeyToLocalDate } from "@/lib/time-zone";
import type { HistoricalPlanCalendarData } from "@/lib/queries/stats";
import type { TimeRange } from "@/lib/stats-ranges";
import type { TrainingLoadPoint } from "@/lib/training-load";
import { computeSuggestedWeeklyLoad, type VolumeRecommendation } from "@/lib/volume-recommendation";

interface Props {
  adherence: AdherenceWeek[];
  planCalendarData: HistoricalPlanCalendarData;
  timeRange: TimeRange;
  trainingLoad: TrainingLoadPoint[];
}

const BAND_STYLES: Record<VolumeRecommendation["band"], { label: string; tone: string }> = {
  ramp: { label: "Ramp", tone: "text-good" },
  maintain: { label: "Maintain", tone: "text-soft" },
  deload: { label: "Deload", tone: "text-warn" },
};

export default function PlanTab({ adherence, planCalendarData, timeRange, trainingLoad }: Props) {
  const latest = adherence[adherence.length - 1] ?? null;
  const volumeRecommendation = computeSuggestedWeeklyLoad(trainingLoad);
  const todayStr = planCalendarData.todayKey;
  const totals = adherence.reduce(
    (acc, week) => {
      acc.planned += week.summary.planned;
      acc.completed += week.summary.completed + week.summary.swapped;
      acc.missed += week.summary.missed;
      acc.skipped += week.summary.skipped;
      return acc;
    },
    { planned: 0, completed: 0, missed: 0, skipped: 0 }
  );
  const rate = totals.planned > 0 ? Math.round((totals.completed / totals.planned) * 100) : null;
  const chartData = adherence.map((week) => ({
    week: week.weekStart,
    completed: week.summary.completed + week.summary.swapped,
    missed: week.summary.missed,
    pending: week.summary.pending,
    skipped: week.summary.skipped,
  }));
  const currentWeekDays = latest ? groupSlotsByDay(latest.slots) : [];
  const currentWeekDone = latest ? latest.summary.completed + latest.summary.swapped : 0;
  const currentWeekLabel =
    latest && latest.summary.planned > 0 ? `${currentWeekDone}/${latest.summary.planned} done` : "No planned sessions";
  const calendarMonths = timeRange === "all" ? buildPlanCalendarMonths(adherence, planCalendarData) : [];

  return (
    <div className="flex flex-col gap-4">
        <div className="card grid grid-cols-4 gap-x-4 gap-y-5 p-5">
        <Stat label="Adherence" value={rate === null ? "—" : `${rate}%`} />
        <Stat label="Completed" value={String(totals.completed)} />
        <Stat label="Missed" value={String(totals.missed)} />
        <Stat label="Skipped" value={String(totals.skipped)} />
      </div>

      {calendarMonths.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="section-title">Calendar</h3>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {calendarMonths.map((month) => (
              <CalendarMonth
                key={month.key}
                year={month.year}
                month={month.month}
                activeDays={month.activeDays}
                badge={month.badge}
                today={dateKeyToLocalDate(todayStr)}
              />
            ))}
          </div>
        </div>
      )}

      <div className="card p-5">
        <h3 className="section-title mb-4">Sessions done each week</h3>
        {chartData.length === 0 || totals.planned === 0 ? (
          <p className="text-muted text-sm">No planned sessions for this period.</p>
        ) : (
          <div className="h-44">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid {...CHART_GRID_PROPS} />
                <XAxis dataKey="week" tick={CHART_TICK} tickLine={false} tickFormatter={formatChartDate} />
                <YAxis allowDecimals={false} tick={CHART_TICK} tickLine={false} axisLine={false} />
                <Tooltip {...CHART_TOOLTIP_PROPS} />
                <Bar maxBarSize={36} dataKey="completed" stackId="a" fill="var(--accent)" radius={[2, 2, 0, 0]} />
                <Bar maxBarSize={36} dataKey="missed" stackId="a" fill="var(--bad)" radius={[2, 2, 0, 0]} />
                <Bar maxBarSize={36} dataKey="pending" stackId="a" fill="rgba(255,255,255,0.2)" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {volumeRecommendation && (
        <div className="card p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="section-title">Suggested load this week</h3>
            <span className={`text-sm font-medium ${BAND_STYLES[volumeRecommendation.band].tone}`}>
              {BAND_STYLES[volumeRecommendation.band].label}
            </span>
          </div>
          <div className="figure text-[2rem]">
            {volumeRecommendation.suggestedWeeklyTL}
            <span className="figure-unit">TL</span>
          </div>
          <p className="mt-1 text-xs text-faint">
            Recent baseline: {volumeRecommendation.baselineWeeklyTL} TL/week
          </p>
          <p className="mt-2 text-sm text-muted">{volumeRecommendation.rationale}</p>
        </div>
      )}

      {latest && currentWeekDays.length > 0 && (
        <div className="card p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="section-title">This week</h3>
            <span className="text-sm text-muted">
              {currentWeekLabel}
            </span>
          </div>
          <div className="-mx-5 -mb-5">
            {currentWeekDays.map((day, index) => {
              const isToday = day.date === todayStr;

              return (
                <div
                  key={day.date}
                  className={`grid grid-cols-[3.75rem_1fr] gap-3 px-5 py-3 text-sm ${
                    index > 0 ? "border-t border-line" : ""
                  } ${isToday ? "bg-fill" : ""}`}
                >
                  <div className="pt-0.5">
                    <div className={`font-medium ${isToday ? "text-white" : "text-muted"}`}>
                      {isToday ? "Today" : day.weekday}
                    </div>
                    <div className="mt-0.5 text-xs text-faint">{formatChartDate(day.date)}</div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {day.workout ? <SlotCell item={day.workout} /> : <RestCell kind="Workout" />}
                    {day.cardio ? <SlotCell item={day.cardio} /> : <RestCell kind="Cardio" />}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

type CurrentWeekSlot = AdherenceWeek["slots"][number];

interface PlanCalendarMonth {
  key: string;
  year: number;
  month: number;
  activeDays: Map<string, number>;
  badge: string | null;
}

const STATUS_TONES: Record<CurrentWeekSlot["status"], string> = {
  completed: "text-good",
  swapped: "text-soft",
  missed: "text-bad",
  skipped: "text-faint",
  pending: "text-faint",
};

function groupSlotsByDay(slots: AdherenceWeek["slots"]) {
  const days = new Map<string, { date: string; weekday: string; workout: CurrentWeekSlot | null; cardio: CurrentWeekSlot | null }>();

  for (const item of slots) {
    const { slot } = item;
    const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(
      new Date(`${slot.date}T12:00:00Z`)
    );

    const existing = days.get(slot.date) ?? { date: slot.date, weekday, workout: null, cardio: null };
    existing[slot.kind] = item;
    days.set(slot.date, existing);
  }

  return Array.from(days.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function parseLocalDate(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function monthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function getOrCreateMonth(
  months: Map<string, { year: number; month: number; planned: number; completed: number; activeDays: Map<string, number> }>,
  date: Date
) {
  const key = monthKey(date);
  const month = months.get(key) ?? {
    year: date.getFullYear(),
    month: date.getMonth(),
    planned: 0,
    completed: 0,
    activeDays: new Map<string, number>(),
  };
  months.set(key, month);
  return month;
}

function buildPlanCalendarMonths(
  adherence: AdherenceWeek[],
  planCalendarData: HistoricalPlanCalendarData
): PlanCalendarMonth[] {
  const months = new Map<string, { year: number; month: number; planned: number; completed: number; activeDays: Map<string, number> }>();
  let firstDate: Date | null = null;

  for (const week of adherence) {
    for (const item of week.slots) {
      const date = parseLocalDate(item.slot.date);
      const month = getOrCreateMonth(months, date);

      if (item.status !== "skipped") month.planned += 1;

      if (item.status === "completed" || item.status === "swapped") {
        month.completed += 1;
      }

      if (!firstDate || date < firstDate) firstDate = date;
    }
  }

  for (const activity of planCalendarData.activities) {
    const date = parseLocalDate(activity.date ?? activity.start_time.slice(0, 10));
    if (!firstDate || date < firstDate) firstDate = date;
  }

  if (!firstDate) return [];

  const today = dateKeyToLocalDate(planCalendarData.todayKey);
  const activeDays = buildCalendarActiveDays(
    planCalendarData.activities,
    planCalendarData.datePlans,
    today
  );

  for (const [date, count] of activeDays) {
    const dateValue = parseLocalDate(date);
    getOrCreateMonth(months, dateValue).activeDays.set(date, count);
    if (!firstDate || dateValue < firstDate) firstDate = dateValue;
  }

  const cursor = new Date(firstDate.getFullYear(), firstDate.getMonth(), 1);
  const final = new Date(today.getFullYear(), today.getMonth(), 1);

  while (cursor <= final) {
    const key = monthKey(cursor);
    if (!months.has(key)) {
      months.set(key, {
        year: cursor.getFullYear(),
        month: cursor.getMonth(),
        planned: 0,
        completed: 0,
        activeDays: new Map<string, number>(),
      });
    }
    cursor.setMonth(cursor.getMonth() + 1);
  }

  return Array.from(months.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([key, month]) => ({
      key,
      year: month.year,
      month: month.month,
      activeDays: month.activeDays,
      badge: month.planned > 0 ? `${month.completed}/${month.planned} done` : null,
    }));
}

function SlotCell({ item }: { item: CurrentWeekSlot }) {
  return (
    <div className="min-w-0">
      <div className="truncate font-medium text-white">{item.slot.effective?.name ?? "Skipped"}</div>
      <div className={`mt-0.5 text-xs capitalize ${STATUS_TONES[item.status]}`}>{item.status}</div>
    </div>
  );
}

function RestCell({ kind }: { kind: "Workout" | "Cardio" }) {
  return (
    <div className="min-w-0">
      <div className="text-faint">Rest</div>
      <span className="sr-only">{kind}</span>
    </div>
  );
}
