"use client";

import { Stat, StatGroup } from "@/components/ui/Stat";
import { computeE1RM } from "@/lib/e1rm";
import { BalanceScoreCard } from "@/components/strength/BalanceScoreCard";
import { computeStrengthBalance, mergeStrengthInputs, sessionToStrengthInputs, type StrengthBalanceInput } from "@/lib/strength-balance";
import { formatSessionDuration, getSessionElapsedSeconds } from "@/lib/session-timer";
import { formatWeight, weightUnit } from "@/lib/units";
import type { SessionState, Units } from "@/types";

interface Props {
  session: SessionState;
  onClose: () => void;
  units: Units;
  /** Null when the workout belongs to an earlier week, which has no live balance to show. */
  weeklyStrengthInputs: StrengthBalanceInput[] | null;
}

function getDuration(session: SessionState): string {
  return formatSessionDuration(getSessionElapsedSeconds(session));
}

export function SessionSummary({ session, onClose, units, weeklyStrengthInputs }: Props) {
  const loggedExercises = session.exercises.filter((ex) => ex.sets.length > 0);
  const totalSets = loggedExercises.reduce((sum, ex) => sum + ex.sets.length, 0);
  const totalVolume = loggedExercises.reduce(
    (sum, ex) => sum + ex.sets.reduce((s, set) => s + set.weight * set.reps, 0),
    0
  );
  const sessionStrengthInputs = sessionToStrengthInputs(session);
  const weeklyBalance = weeklyStrengthInputs && computeStrengthBalance(
    mergeStrengthInputs([...weeklyStrengthInputs, ...sessionStrengthInputs]),
    { scopeLabel: "this week", nudgeLimit: 1 }
  );

  return (
    <div className="flex flex-col gap-4">
      <StatGroup className="grid-cols-3">
        <Stat label="Duration" value={getDuration(session)} />
        <Stat label="Sets" value={totalSets} />
        <Stat label="Volume" value={formatWeight(totalVolume, units)} unit={weightUnit(units)} />
      </StatGroup>

      {weeklyBalance && <BalanceScoreCard balance={weeklyBalance} contextLabel="this week after this session" compact />}

      {/* Exercise list */}
      <div>
        <h3 className="section-title mb-2 px-1">Exercises</h3>
        <div className="card divide-y divide-line">
          {loggedExercises.map((ex) => {
            const bestE1RM = ex.sets.length > 0
              ? Math.max(...ex.sets.map((s) => computeE1RM(s.weight, s.reps)))
              : 0;
            return (
              <div key={ex.exerciseId} className="flex items-baseline justify-between gap-4 px-4 py-3 text-[0.9375rem]">
                <span>{ex.name}</span>
                <span className="shrink-0 text-[0.8125rem] text-muted">
                  {ex.sets.length} set{ex.sets.length === 1 ? "" : "s"}, {bestE1RM > 0 ? `${formatWeight(bestE1RM, units)} e1RM` : "BW"}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        onClick={onClose}
        className="btn btn-primary w-full"
      >
        Done
      </button>
    </div>
  );
}
