export const dynamic = "force-dynamic";

import {
  getWeeklyStats,
  getBodyWeightHistory,
  getActivityStreak,
  getWeekChecklistData,
  getMonthActiveDays,
  getWeeklyMuscleCoverageSummary,
} from "@/lib/queries/dashboard";
import { getCurrentWeekAdherence } from "@/lib/queries/adherence";
import { getUserDisplayName, getUserTimeZone, getUserUnits } from "@/lib/queries/profile";
import { matchChecklist } from "@/lib/checklist";
import { formatZonedDate } from "@/lib/time-zone";
import { createClient } from "@/lib/supabase/server";
import { WeeklyStatsSummary } from "@/components/dashboard/WeeklyStatsSummary";
import { CalendarStreak } from "@/components/dashboard/CalendarStreak";
import { WeekChecklist } from "@/components/dashboard/WeekChecklist";
import { BodyWeightSparkline } from "@/components/dashboard/BodyWeightSparkline";
import { WeeklyMuscleCoverage } from "@/components/dashboard/WeeklyMuscleCoverage";
import { WeeklyAiSummaryCard } from "@/components/dashboard/WeeklyAiSummaryCard";
import type { Activity, DayType, ScheduleOverride, WeeklyScheduleRow } from "@/types";

export default async function DashboardPage() {
  const [weeklyStats, weeklyMuscleCoverageSummary, bodyWeightData, streak, checklistData, units, activeDays, displayName, adherence, timeZone] = await Promise.all([
    getWeeklyStats(),
    getWeeklyMuscleCoverageSummary(),
    getBodyWeightHistory(30),
    getActivityStreak(),
    getWeekChecklistData(),
    getUserUnits(),
    getMonthActiveDays(),
    getUserDisplayName(),
    getCurrentWeekAdherence(),
    getUserTimeZone(),
  ]);

  const weekStart = adherence.weekStart;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: cachedWeeklySummary } = user
    ? await supabase
        .from("ai_summaries")
        .select("content, generated_at")
        .eq("user_id", user.id)
        .eq("summary_type", "weekly")
        .eq("subject_id", weekStart)
        .maybeSingle()
    : { data: null };

  const todayLabel = formatZonedDate(new Date(), timeZone, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  const dayTypeMap = new Map(
    (checklistData.dayTypes as DayType[]).map((dt) => [dt.id, dt])
  );

  const checklistItems = matchChecklist(
    checklistData.schedule as WeeklyScheduleRow[],
    checklistData.activities as Activity[],
    checklistData.overrides as ScheduleOverride[],
    checklistData.weekStart,
    dayTypeMap,
    timeZone
  );

  return (
    <div className="page-shell flex flex-col">
      <div className="page-header">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="mt-1 text-sm text-muted">
            Hello, {displayName}. Today is {todayLabel}.
          </p>
        </div>
      </div>

      <div className="mobile-landscape-stack grid gap-4 xl:grid-cols-[minmax(0,1fr)_23rem] xl:items-start">
        <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-4">
          <div className="order-1 grid gap-4 xl:order-none">
            <WeeklyStatsSummary {...weeklyStats} units={units} adherence={adherence} />
            <WeeklyAiSummaryCard
              weekStart={weekStart}
              initialContent={cachedWeeklySummary?.content ?? null}
              initialGeneratedAt={cachedWeeklySummary?.generated_at ?? null}
            />
          </div>

          <div className="order-2 xl:order-none">
            <CalendarStreak
              streak={streak}
              activities={activeDays.activities}
              datePlans={activeDays.datePlans}
              todayKey={activeDays.todayKey}
            />
          </div>

          <div className="order-5 xl:order-none">
            <BodyWeightSparkline data={bodyWeightData} units={units} />
          </div>
        </div>

        <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-4">
          <div className="order-3 xl:order-none">
            <WeekChecklist
              items={checklistItems}
              dayTypes={checklistData.dayTypes as DayType[]}
              todayKey={checklistData.todayKey}
            />
          </div>

          <div className="order-4 xl:order-none">
            <WeeklyMuscleCoverage
              coverage={weeklyMuscleCoverageSummary.coverage}
              details={weeklyMuscleCoverageSummary.details}
              totalSets={weeklyMuscleCoverageSummary.totalSets}
              strengthBalance={weeklyMuscleCoverageSummary.strengthBalance}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
