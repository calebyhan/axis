"use client";

import { formatRelativeCalendarDate } from "@/lib/dates";
import { kgToDisplayWeight, roundDisplayWeight, weightUnit } from "@/lib/units";
import type { LastSessionExercise, LastSessionSummary } from "@/lib/last-session";
import type { Units } from "@/types";

interface LastSessionContentProps {
  summary: LastSessionSummary;
  /** Name of today's day type, when the schedule knows it. */
  dayTypeName: string | null;
  /** Name of the day type on the matched session, when it carried one. */
  matchedDayTypeName: string | null;
  units: Units;
  /** Exercises already touched in the live session, shown as done. */
  loggedExerciseIds: Set<string>;
  onSelectExercise: (exerciseId: string) => void;
}

function sessionTitle({ summary, dayTypeName, matchedDayTypeName }: LastSessionContentProps): string {
  if (summary.matchedBy === "day_type") {
    const name = dayTypeName ?? matchedDayTypeName;
    return name ? `Last ${name}` : "Last session";
  }
  return matchedDayTypeName ? `Last similar · ${matchedDayTypeName}` : "Last similar session";
}

function TopSetLine({ exercise, units }: { exercise: LastSessionExercise; units: Units }) {
  const { topSet, setCount } = exercise;
  const weight = roundDisplayWeight(kgToDisplayWeight(topSet.weight, units));

  return (
    <span className="text-xs text-muted">
      {setCount} set{setCount === 1 ? "" : "s"} · top {weight} {weightUnit(units)} × {topSet.reps}
      {topSet.rpe !== null ? ` @ RPE ${topSet.rpe}` : ""}
    </span>
  );
}

function LastSessionRows(props: LastSessionContentProps) {
  const { summary, units, loggedExerciseIds, onSelectExercise } = props;

  return (
    <ul className="flex flex-col gap-1">
      {summary.exercises.map((exercise) => {
        const logged = loggedExerciseIds.has(exercise.exerciseId);
        return (
          <li key={exercise.exerciseId}>
            <button
              type="button"
              onClick={() => onSelectExercise(exercise.exerciseId)}
              className="w-full flex items-center justify-between gap-3 rounded-lg p-3 text-left border border-transparent hover:bg-surface hover:border-border transition-all"
            >
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-sm font-medium ${logged ? "text-muted" : ""}`}>
                  {exercise.name}
                </span>
                <TopSetLine exercise={exercise} units={units} />
              </span>
              {logged ? (
                <span className="shrink-0 text-xs text-green-400" aria-label="Already logged today">
                  Logged
                </span>
              ) : (
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="size-4 shrink-0 text-muted">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Inline recall card for the session empty state. */
export function LastSessionCard(props: LastSessionContentProps) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 mb-2">
        <p className="text-xs text-muted uppercase tracking-wide">{sessionTitle(props)}</p>
        <p className="text-xs text-muted">{formatRelativeCalendarDate(props.summary.startTime, new Date(), { weekday: "long" })}</p>
      </div>
      <div className="card p-1">
        <LastSessionRows {...props} />
      </div>
    </div>
  );
}

/** Same content as a bottom sheet, for recall mid-workout. */
export function LastSessionSheet({ onDismiss, ...props }: LastSessionContentProps & { onDismiss: () => void }) {
  const title = sessionTitle(props);

  return (
    <dialog
      open
      aria-labelledby="last-session-title"
      className="fixed inset-0 m-0 p-0 border-0 max-w-none max-h-none w-full h-full bg-background/80 z-50 flex items-end"
    >
      <div
        className="absolute inset-0"
        aria-hidden="true"
        onClick={onDismiss}
        onKeyDown={(event) => event.key === "Escape" && onDismiss()}
      />
      <div className="relative z-10 w-full card rounded-b-none p-5 pb-nav max-h-[75vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-3 mb-1">
          <h3 id="last-session-title" className="font-medium">{title}</h3>
          <button type="button" onClick={onDismiss} className="rounded-lg px-3 py-2 text-sm text-muted hover:text-white">
            Close
          </button>
        </div>
        <p className="text-xs text-muted mb-4">
          {formatRelativeCalendarDate(props.summary.startTime, new Date(), { weekday: "long" })}
        </p>
        <LastSessionRows {...props} />
      </div>
    </dialog>
  );
}
