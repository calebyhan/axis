export const dynamic = "force-dynamic";

import { getDashboardData } from "@/lib/queries/dashboard";
import { formatZonedDate } from "@/lib/time-zone";
import { DeloadNotice } from "@/components/dashboard/DeloadNotice";
import { WeeklyStatsSummary } from "@/components/dashboard/WeeklyStatsSummary";
import { CalendarStreak } from "@/components/dashboard/CalendarStreak";
import { WeekChecklist } from "@/components/dashboard/WeekChecklist";
import { BodyWeightSparkline } from "@/components/dashboard/BodyWeightSparkline";
import { WeeklyMuscleCoverage } from "@/components/dashboard/WeeklyMuscleCoverage";
import { WeeklyAiSummaryCard } from "@/components/dashboard/WeeklyAiSummaryCard";

export default async function DashboardPage() {
  const {
    timeZone,
    todayKey,
    weekStart,
    units,
    displayName,
    dayTypes,
    bodyWeight,
    weeklyStats,
    muscleCoverage,
    streak,
    calendar,
    checklist,
    adherence,
    aiSummary,
    deload,
  } = await getDashboardData();

  const todayLabel = formatZonedDate(new Date(), timeZone, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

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
            {deload && <DeloadNotice {...deload} />}
            <WeeklyStatsSummary {...weeklyStats} units={units} adherence={adherence} />
            <WeeklyAiSummaryCard
              weekStart={weekStart}
              initialContent={aiSummary?.content ?? null}
              initialGeneratedAt={aiSummary?.generated_at ?? null}
            />
          </div>

          <div className="order-2 xl:order-none">
            <CalendarStreak
              streak={streak}
              activities={calendar.activities}
              datePlans={calendar.datePlans}
              todayKey={todayKey}
            />
          </div>

          <div className="order-5 xl:order-none">
            <BodyWeightSparkline data={bodyWeight} units={units} />
          </div>
        </div>

        <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-4">
          <div className="order-3 xl:order-none">
            <WeekChecklist
              items={checklist}
              dayTypes={dayTypes}
              todayKey={todayKey}
            />
          </div>

          <div className="order-4 xl:order-none">
            <WeeklyMuscleCoverage
              coverage={muscleCoverage.coverage}
              details={muscleCoverage.details}
              totalSets={muscleCoverage.totalSets}
              strengthBalance={muscleCoverage.strengthBalance}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
