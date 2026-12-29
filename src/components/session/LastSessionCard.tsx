"use client";

import { formatRelativeCalendarDate } from "@/lib/dates";
import { describeFeel } from "@/lib/exercise-feel";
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
  return matchedDayTypeName ? `Last similar (${matchedDayTypeName})` : "Last similar session";
}

function TopSetLine({ exercise, units }: { exercise: LastSessionExercise; units: Units }) {
  const { topSet, setCount } = exercise;
  const rating = describeFeel(topSet.feel, topSet.rpe);
  const weight = roundDisplayWeight(kgToDisplayWeight(topSet.weight, units));

  return (
    <span className="text-[0.8125rem] text-muted">
      {setCount} set{setCount === 1 ? "" : "s"}, top {weight} {weightUnit(units)} × {topSet.reps}
      {rating && `, ${rating}`}
    </span>
  );
}

function LastSessionRows(props: LastSessionContentProps) {
  const { summary, units, loggedExerciseIds, onSelectExercise } = props;

  return (
    <ul className="divide-y divide-line">
      {summary.exercises.map((exercise) => {
        const logged = loggedExerciseIds.has(exercise.exerciseId);
        return (
          <li key={exercise.exerciseId}>
            <button
              type="button"
              onClick={() => onSelectExercise(exercise.exerciseId)}
              className="row-hover flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
            >
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-[0.9375rem] font-medium ${logged ? "text-muted" : ""}`}>
                  {exercise.name}
                </span>
                <TopSetLine exercise={exercise} units={units} />
              </span>
              {logged ? (
                <span className="shrink-0 text-xs text-good" aria-label="Already logged today">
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
      <div className="flex items-baseline justify-between gap-3 mb-2 px-1">
        <h3 className="section-title">{sessionTitle(props)}</h3>
        <p className="text-sm text-muted">{formatRelativeCalendarDate(props.summary.startTime, new Date(), { weekday: "long" })}</p>
      </div>
      <div className="card overflow-hidden">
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
      className="absolute inset-0 z-20 m-0 flex h-full max-h-none w-full max-w-none items-end border-0 bg-black/70 p-0"
    >
      <div
        className="absolute inset-0"
        aria-hidden="true"
        onClick={onDismiss}
        onKeyDown={(event) => event.key === "Escape" && onDismiss()}
      />
      <div className="relative z-10 max-h-[80%] w-full overflow-y-auto rounded-t-3xl bg-raised p-5 pb-nav lg:pb-5">
        <div className="flex items-center justify-between gap-3 mb-1">
          <h3 id="last-session-title" className="section-title">{title}</h3>
          <button type="button" onClick={onDismiss} className="btn btn-sm">
            Close
          </button>
        </div>
        <p className="mb-2 text-sm text-muted">
          {formatRelativeCalendarDate(props.summary.startTime, new Date(), { weekday: "long" })}
        </p>
        <LastSessionRows {...props} />
      </div>
    </dialog>
  );
}
