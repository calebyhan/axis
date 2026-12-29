import Link from "next/link";
import { describeFeel, FEEL_LABELS } from "@/lib/exercise-feel";
import { bestSet, type ExerciseSession } from "@/lib/exercise-history";
import { formatZonedDate } from "@/lib/time-zone";
import { kgToDisplayWeight, roundDisplayWeight, weightUnit } from "@/lib/units";
import type { Units } from "@/types";

function displayWeight(kg: number, units: Units): number {
  return roundDisplayWeight(kgToDisplayWeight(kg, units));
}

export function ExerciseSetRows({ session, units }: { session: ExerciseSession; units: Units }) {
  return (
    <div className="flex flex-col gap-0.5">
      {session.sets.map((set, index) => {
        // The answer is about the whole exercise, so it is shown once with the date.
        const oldRating = session.feel ? null : describeFeel(null, set.rpe);
        return (
          <div key={index} className="grid grid-cols-[3.25rem_minmax(0,1fr)_3.75rem] gap-2 text-sm">
            <span className="text-muted">Set {set.setNumber}</span>
            <span className="min-w-0 truncate">
              {displayWeight(set.weight, units)} {weightUnit(units)} × {set.reps}
              {oldRating && <span className="text-muted"> @ {oldRating}</span>}
            </span>
            {set.e1rm > 0 && <span className="text-right text-muted">{displayWeight(set.e1rm, units).toFixed(1)}</span>}
          </div>
        );
      })}
    </div>
  );
}

interface Props {
  sessions: ExerciseSession[]; // newest first
  /** How many to show. The one after them is still needed, for the change since then. */
  count: number;
  units: Units;
  timeZone: string;
  linkToWorkout?: boolean;
}

export function ExerciseSessionList({ sessions, count, units, timeZone, linkToWorkout = false }: Props) {
  return (
    <ul className="flex flex-col gap-3">
      {sessions.slice(0, count).map((session, i) => {
        const older = sessions[i + 1];
        const change = older ? bestSet(session.sets)!.e1rm - bestSet(older.sets)!.e1rm : 0;
        const date = formatZonedDate(session.startTime, timeZone, { month: "short", day: "numeric", year: "numeric" });
        return (
          <li key={session.activityId} className="border-t border-line pt-3 first:border-0 first:pt-0">
            <div className="mb-1 flex items-center justify-between gap-3 text-xs text-muted">
              <span>
                {linkToWorkout
                  ? <Link href={`/activity/${session.activityId}`} className="text-sm font-medium text-white hover:text-accent">{date}</Link>
                  : date}
                {session.feel && `, ${FEEL_LABELS[session.feel]}`}
              </span>
              {change !== 0 && (
                <span className={change > 0 ? "text-good" : "text-bad"}>
                  {change > 0 ? "+" : ""}{displayWeight(change, units).toFixed(1)} {weightUnit(units)}
                </span>
              )}
            </div>
            <ExerciseSetRows session={session} units={units} />
          </li>
        );
      })}
    </ul>
  );
}
