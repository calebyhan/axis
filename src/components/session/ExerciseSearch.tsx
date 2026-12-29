"use client";

import { useId, useMemo, useRef, useState } from "react";
import type { Exercise, MuscleGroup } from "@/types";
import { summarizeMuscleTags } from "@/lib/muscle-tags";
import { muscleGroupLabel, searchExercises } from "@/lib/exercise-search";

const RECENT_COUNT = 8;
const UNSEARCHED_COUNT = 40;

interface Props {
  exercises: Exercise[];
  onSelect: (exercise: Exercise) => void;
  scoredOrder?: string[];
  /** Listed first until a search is typed, most recent first. */
  recentIds?: string[];
  defaultMuscles?: MuscleGroup[];
  collapseUntilTyped?: boolean;
}

export function ExerciseSearch({
  exercises,
  onSelect,
  scoredOrder,
  recentIds,
  defaultMuscles,
  collapseUntilTyped = false,
}: Props) {
  const [query, setQuery] = useState("");
  const [selectedMuscles, setSelectedMuscles] = useState<MuscleGroup[] | "all" | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchId = useId();
  const normalizedQuery = query.trim();

  const activeMuscs = useMemo(() => {
    if (selectedMuscles === "all") return null;
    if (selectedMuscles) return selectedMuscles;
    if (normalizedQuery) return null;
    return defaultMuscles && defaultMuscles.length > 0 ? defaultMuscles : null;
  }, [defaultMuscles, normalizedQuery, selectedMuscles]);

  const filtered = useMemo(() => {
    if (!activeMuscs) return exercises;
    return exercises.filter((e) =>
      e.primary_muscles.some((m) => activeMuscs.includes(m)) ||
      e.secondary_muscles.some((m) => activeMuscs.includes(m))
    );
  }, [exercises, activeMuscs]);

  const { recent, results } = useMemo(() => {
    if (normalizedQuery) return { recent: [], results: searchExercises(filtered, normalizedQuery, 20) };

    const remaining = new Map(filtered.map((exercise) => [exercise.id, exercise]));
    const take = (ids: string[], limit = Infinity) => {
      const taken: Exercise[] = [];
      for (const id of ids) {
        if (taken.length >= limit) break;
        const exercise = remaining.get(id);
        if (exercise && remaining.delete(id)) taken.push(exercise);
      }
      return taken;
    };
    return {
      recent: take(recentIds ?? [], RECENT_COUNT),
      results: [...take(scoredOrder ?? []), ...remaining.values()].slice(0, UNSEARCHED_COUNT),
    };
  }, [filtered, normalizedQuery, recentIds, scoredOrder]);

  function toggleMuscle(m: MuscleGroup) {
    setSelectedMuscles((prev) => {
      const implicitMuscles = normalizedQuery
        ? null
        : (defaultMuscles && defaultMuscles.length > 0 ? defaultMuscles : null);
      const current = prev === "all" ? null : prev ?? implicitMuscles;

      if (!current) return [m];
      if (current.includes(m)) {
        const next = current.filter((x) => x !== m);
        return next.length === 0 ? "all" : next;
      }
      return [...current, m];
    });
  }

  // Chips: only show when there's a default set to use as a starting point
  const chipMuscs = defaultMuscles && defaultMuscles.length > 0 ? defaultMuscles : null;

  return (
    <div className="flex flex-col gap-3">
      {chipMuscs && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Exercise muscle filters">
          <button
            type="button"
            aria-pressed={activeMuscs === null}
            onClick={() => setSelectedMuscles("all")}
            className="chip"
          >
            All
          </button>
          {chipMuscs.map((m) => {
            const on = activeMuscs?.includes(m) ?? false;
            return (
              <button
                key={m}
                type="button"
                aria-pressed={on}
                onClick={() => toggleMuscle(m)}
                className="chip"
              >
                {muscleGroupLabel(m)}
              </button>
            );
          })}
        </div>
      )}

      <input
        id={searchId}
        aria-label="Search exercises"
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search exercises or muscles"
        className="field"
      />

      {(!collapseUntilTyped || query.trim()) && (
        <ul className="card max-h-[45vh] divide-y divide-line overflow-y-auto">
          {recent.length > 0 && <ListHeading>Recent</ListHeading>}
          {recent.map((ex) => <ExerciseOption key={ex.id} exercise={ex} onSelect={onSelect} />)}
          {recent.length > 0 && results.length > 0 && (
            <ListHeading>{scoredOrder?.length ? "To balance your week" : "More exercises"}</ListHeading>
          )}
          {results.map((ex) => <ExerciseOption key={ex.id} exercise={ex} onSelect={onSelect} />)}
          {recent.length + results.length === 0 && (
            <li className="text-muted text-sm text-center py-6">No exercises found</li>
          )}
        </ul>
      )}
    </div>
  );
}

function ListHeading({ children }: { children: string }) {
  return <li className="bg-fill px-4 py-1.5 text-[0.8125rem] text-muted">{children}</li>;
}

function ExerciseOption({ exercise, onSelect }: { exercise: Exercise; onSelect: (exercise: Exercise) => void }) {
  return (
    <li>
      <button type="button" onClick={() => onSelect(exercise)} className="row-hover w-full px-4 py-3 text-left">
        <div className="text-[0.9375rem] font-medium">{exercise.name}</div>
        <div className="mt-0.5 text-[0.8125rem] capitalize text-muted">
          {exercise.equipment}, {exercise.movement_pattern.replace(/_/g, " ")}
          {(exercise.muscle_tags ?? []).length > 0 ? `, ${summarizeMuscleTags(exercise.muscle_tags)}` : ""}
        </div>
      </button>
    </li>
  );
}
