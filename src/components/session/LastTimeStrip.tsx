"use client";

import { useMemo } from "react";
import { useExerciseHistory } from "@/hooks/useExerciseHistory";
import { detectStall, effortScore } from "@/lib/lift-progress";
import { kgToDisplayWeight, roundDisplayWeight, weightUnit } from "@/lib/units";
import type { Exercise, Units } from "@/types";

interface Props {
  exercise: Exercise;
  currentSetIndex: number; // 0-based index of the set about to be logged
  units: Units;
  onViewHistory: () => void;
}

export function LastTimeStrip({ exercise, currentSetIndex, units, onViewHistory }: Props) {
  const { sessions, loading } = useExerciseHistory(exercise.id);
  const unit = weightUnit(units);
  const stall = useMemo(
    () => detectStall(
      sessions.map((sets) => ({
        startTime: sets[0].session_date,
        score: Math.max(...sets.map((set) => effortScore(set.weight, set.reps, set.rpe))),
      })),
      new Date()
    ),
    [sessions]
  );

  function d(kg: number) {
    return roundDisplayWeight(kgToDisplayWeight(kg, units));
  }

  if (loading) return null;

  const lastSession = sessions[0];
  if (!lastSession || lastSession.length === 0) return null;

  const matchingSet = lastSession[currentSetIndex] ?? lastSession[lastSession.length - 1];
  const allTimeMax = sessions.flat().reduce((best, s) => (s.e1rm > best.e1rm ? s : best), lastSession[0]);

  return (
    <div className="rounded-xl bg-fill px-3.5 py-2.5 text-[0.8125rem]">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-muted">Set {matchingSet.set_number} last time</div>
          <div className="mt-0.5 font-medium text-white">
            {d(matchingSet.weight)} {unit} × {matchingSet.reps} @ RPE {matchingSet.rpe}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-muted">Best e1RM</div>
          <div className="mt-0.5 font-medium text-white">{d(allTimeMax.e1rm).toFixed(0)} {unit}</div>
        </div>
        <button type="button" onClick={onViewHistory} className="btn btn-sm shrink-0">
          History
        </button>
      </div>
      {stall && (
        <p className="mt-2 border-t border-line pt-2 text-warn">
          {stall.slipping ? "Slipping" : "Level"} for {stall.sessions} sessions. Try more reps at a lighter weight, or a close variation.
        </p>
      )}
    </div>
  );
}
