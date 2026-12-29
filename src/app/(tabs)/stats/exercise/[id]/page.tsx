import Link from "next/link";
import { notFound } from "next/navigation";
import { E1RMTrendChart } from "@/components/exercise/E1RMTrendChart";
import { ExerciseHistoryCard } from "@/components/exercise/ExerciseHistoryCard";
import { Stat } from "@/components/ui/Stat";
import { e1rmTrend } from "@/lib/e1rm-trend";
import { bestSet } from "@/lib/exercise-history";
import { detectStall, effortScore } from "@/lib/lift-progress";
import { getExerciseHistory } from "@/lib/queries/exercise";
import { getUserTimeZone, getUserUnits } from "@/lib/queries/profile";
import { formatZonedDate } from "@/lib/time-zone";
import { formatWeight, weightUnit } from "@/lib/units";

export const dynamic = "force-dynamic";
export const metadata = { title: "Exercise — Axis", description: "Progress on one exercise" };

export default async function ExercisePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [history, units, timeZone] = await Promise.all([getExerciseHistory(id), getUserUnits(), getUserTimeZone()]);
  if (!history) notFound();

  const { exercise, sessions } = history;
  const allSets = sessions.flatMap((session) => session.sets);
  const best = bestSet(allSets);
  const weighted = best !== null && best.e1rm > 0;
  const trend = e1rmTrend(sessions);
  const stall = detectStall(
    sessions.map(({ startTime, sets, feel }) => ({
      startTime,
      score: Math.max(...sets.map((set) => effortScore(set.weight, set.reps, feel))),
    })),
    new Date()
  );

  return (
    <div className="page-shell flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Link href="/stats" aria-label="Back to stats" className="icon-btn shrink-0">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="size-4">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold tracking-tight">{exercise.name}</h1>
          <p className="text-[0.8125rem] capitalize text-muted">{exercise.equipment}, {exercise.movement_pattern.replace(/_/g, " ")}</p>
        </div>
      </div>

      {sessions.length === 0 ? (
        <div className="card p-5 text-sm text-muted">No logged sets for this exercise yet.</div>
      ) : (
        <>
          <div className="card grid grid-cols-3 gap-x-4 gap-y-5 p-5">
            {weighted
              ? <Stat label="Best e1RM" value={formatWeight(best.e1rm, units)} unit={weightUnit(units)} />
              : <Stat label="Most reps" value={String(Math.max(...allSets.map((set) => set.reps)))} />}
            <Stat label="Sessions" value={String(sessions.length)} />
            <Stat label="Last" value={formatZonedDate(sessions[0].startTime, timeZone, { month: "short", day: "numeric" })} />
            {weighted && (
              <p className="col-span-3 text-[0.8125rem] text-muted">
                Best from {formatWeight(best.weight, units)} {weightUnit(units)} × {best.reps}
              </p>
            )}
          </div>

          {stall && (
            <p className="rounded-2xl bg-warn-fill p-4 text-sm text-warn">
              {stall.slipping ? "Slipping" : "Level"} for {stall.sessions} sessions. Try more reps at a lighter weight, or a close variation.
            </p>
          )}

          {weighted && trend.length > 1 && (
            <section className="card p-5">
              <h2 className="section-title mb-3">Estimated 1RM</h2>
              <E1RMTrendChart points={trend} units={units} timeZone={timeZone} className="h-48" />
            </section>
          )}

          <ExerciseHistoryCard sessions={sessions} units={units} timeZone={timeZone} />
        </>
      )}
    </div>
  );
}
