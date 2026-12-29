"use client";

import { useMemo, useState } from "react";
import { E1RMTrendChart } from "@/components/exercise/E1RMTrendChart";
import { ExerciseSessionList } from "@/components/exercise/ExerciseSessionList";
import { e1rmTrend } from "@/lib/e1rm-trend";
import { bestSet, type ExerciseSession } from "@/lib/exercise-history";
import { kgToDisplayWeight, roundDisplayWeight, weightUnit } from "@/lib/units";
import type { Units } from "@/types";

const PREVIEW_SESSIONS = 3;
const CHART_SESSIONS = 20;

interface Props {
  exerciseName: string;
  sessions: ExerciseSession[]; // newest first, never empty
  units: Units;
  onDismiss: () => void;
}

export function RecentStatsPanel({ exerciseName, sessions, units, onDismiss }: Props) {
  const [expanded, setExpanded] = useState(false);
  const best = useMemo(() => bestSet(sessions.flatMap((session) => session.sets)), [sessions]);
  const trend = useMemo(() => e1rmTrend(sessions).slice(-CHART_SESSIONS), [sessions]);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const unit = weightUnit(units);

  function d(kg: number) {
    return roundDisplayWeight(kgToDisplayWeight(kg, units));
  }

  return (
    <dialog
      open
      aria-labelledby="recent-stats-title"
      className="absolute inset-0 z-20 m-0 flex h-full max-h-none w-full max-w-none items-end border-0 bg-black/70 p-0"
    >
      <div className="absolute inset-0" aria-hidden="true" onClick={onDismiss} onKeyDown={(e) => e.key === "Escape" && onDismiss()} />
      <div className="relative z-10 max-h-[80%] w-full overflow-y-auto rounded-t-3xl bg-raised p-5 pb-nav lg:pb-5">
        <div className="flex items-center justify-between mb-4">
          <h3 id="recent-stats-title" className="section-title">{exerciseName}</h3>
          <button type="button" onClick={onDismiss} className="btn btn-sm">Close</button>
        </div>

        <div className="flex flex-col gap-5">
          {best && best.e1rm > 0 && (
            <div>
              <h4 className="text-sm font-medium text-muted">Best estimated 1RM</h4>
              <div className="mt-1 flex items-baseline gap-3">
                <span className="figure text-[2rem]">
                  {d(best.e1rm).toFixed(1)}
                  <span className="figure-unit">{unit}</span>
                </span>
                <span className="text-sm text-muted">from {d(best.weight)} {unit} × {best.reps}</span>
              </div>
            </div>
          )}

          {best && best.e1rm > 0 && trend.length > 1 && (
            <div>
              <h4 className="mb-1 text-sm font-medium text-muted">Estimated 1RM</h4>
              <E1RMTrendChart points={trend} units={units} timeZone={timeZone} />
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-sm font-medium text-muted">Sessions</h4>
              {sessions.length > PREVIEW_SESSIONS && (
                <button type="button" onClick={() => setExpanded((value) => !value)} className="text-xs text-accent hover:underline">
                  {expanded ? "Show less" : `Show all ${sessions.length}`}
                </button>
              )}
            </div>
            <ExerciseSessionList sessions={sessions} count={expanded ? sessions.length : PREVIEW_SESSIONS} units={units} timeZone={timeZone} />
          </div>
        </div>
      </div>
    </dialog>
  );
}
