"use client";

import { useMemo } from "react";
import { describeFeel } from "@/lib/exercise-feel";
import { bestSet, type ExerciseSession } from "@/lib/exercise-history";
import { detectStall, effortScore } from "@/lib/lift-progress";
import type { NextSet } from "@/lib/next-set";
import { kgToDisplayWeight, roundDisplayWeight, weightUnit } from "@/lib/units";
import type { Units } from "@/types";

interface Props {
  sessions: ExerciseSession[]; // newest first
  loading: boolean;
  currentSetIndex: number; // 0-based index of the set about to be logged
  /** Already filled in below. Shown here with its reason until the first set is logged. */
  suggestion: NextSet | null;
  units: Units;
  onViewHistory: () => void;
}

export function LastTimeStrip({ sessions, loading, currentSetIndex, suggestion, units, onViewHistory }: Props) {
  const unit = weightUnit(units);
  const stall = useMemo(
    () => detectStall(
      sessions.map(({ startTime, sets, feel }) => ({
        startTime,
        score: Math.max(...sets.map((set) => effortScore(set.weight, set.reps, feel))),
      })),
      new Date()
    ),
    [sessions]
  );

  function d(kg: number) {
    return roundDisplayWeight(kgToDisplayWeight(kg, units));
  }

  // Holds the space, so the inputs below don't move under a finger when history arrives.
  if (loading) return <div aria-hidden="true" className="h-[6.25rem] animate-pulse rounded-xl bg-fill" />;

  const lastSession = sessions[0];
  if (!lastSession) return null;

  const matchingSet = lastSession.sets[currentSetIndex] ?? lastSession.sets[lastSession.sets.length - 1];
  const rating = describeFeel(lastSession.feel, matchingSet.rpe);
  const best = bestSet(sessions.flatMap((session) => session.sets))!;

  return (
    <div className="rounded-xl bg-fill px-3.5 py-2.5 text-[0.8125rem]">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-muted">Set {matchingSet.setNumber} last time</div>
          <div className="mt-0.5 font-medium text-white">
            {d(matchingSet.weight)} {unit} × {matchingSet.reps}
            {rating && <span className="font-normal text-muted">, {rating}</span>}
          </div>
        </div>
        {best.e1rm > 0 && (
          <div className="shrink-0 text-right">
            <div className="text-muted">Best e1RM</div>
            <div className="mt-0.5 font-medium text-white">{d(best.e1rm).toFixed(0)} {unit}</div>
          </div>
        )}
        <button type="button" onClick={onViewHistory} className="btn btn-sm shrink-0">
          History
        </button>
      </div>
      {suggestion && currentSetIndex === 0 && (
        <p className="mt-2 border-t border-line pt-2 text-muted">
          <span className="font-medium text-white">Try {d(suggestion.weight)} {unit} × {suggestion.reps}.</span> {suggestion.reason}
        </p>
      )}
      {stall && (
        <p className="mt-2 border-t border-line pt-2 text-warn">
          {stall.slipping ? "Slipping" : "Level"} for {stall.sessions} sessions
        </p>
      )}
    </div>
  );
}
