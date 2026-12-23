"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { MuscleHeatmap } from "@/components/heatmap/MuscleHeatmap";
import { computeE1RM } from "@/lib/e1rm";
import { muscleTagLabel } from "@/lib/muscle-tags";
import { createClient } from "@/lib/supabase/client";
import { formatWeight, weightUnit } from "@/lib/units";
import { Stat } from "@/components/ui/Stat";
import type { Exercise, MuscleGroup, Units } from "@/types";

type SelectedMuscle = MuscleGroup | "all";
type HistoryFilter = "all" | "logged" | "not_logged";

type ActivityRelation = {
  id: string;
  start_time: string;
};

type HistoryRow = {
  id: string;
  activity_id: string;
  set_number: number;
  reps: number;
  weight: number;
  rpe: number | null;
  created_at: string;
  activities?: ActivityRelation | ActivityRelation[] | null;
};

type SetRecord = {
  id: string;
  activityId: string;
  sessionDate: string;
  setNumber: number;
  reps: number;
  weight: number;
  rpe: number | null;
  e1rm: number;
};

type SessionGroup = {
  activityId: string;
  sessionDate: string;
  sets: SetRecord[];
  bestE1RM: number;
  totalVolume: number;
};

const MUSCLE_LABELS: Record<MuscleGroup, string> = {
  chest: "Chest",
  front_delt: "Front delts",
  lateral_delt: "Lateral delts",
  rear_delt: "Rear delts",
  triceps: "Triceps",
  biceps: "Biceps",
  forearm: "Forearms",
  upper_back: "Upper back",
  lats: "Lats",
  traps: "Traps",
  lower_back: "Lower back",
  glutes: "Glutes",
  quads: "Quads",
  hamstrings: "Hamstrings",
  calves: "Calves",
  hip_flexors: "Hip flexors",
  adductors: "Adductors",
  abs: "Abs",
  obliques: "Obliques",
};

const MUSCLE_SECTIONS: { label: string; muscles: MuscleGroup[] }[] = [
  { label: "Push", muscles: ["chest", "front_delt", "lateral_delt", "triceps"] },
  { label: "Pull", muscles: ["upper_back", "lats", "traps", "rear_delt", "biceps", "forearm"] },
  { label: "Legs", muscles: ["glutes", "quads", "hamstrings", "calves", "hip_flexors", "adductors", "lower_back"] },
  { label: "Core", muscles: ["abs", "obliques"] },
];

const HISTORY_FILTERS: { value: HistoryFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "logged", label: "Logged before" },
  { value: "not_logged", label: "Not logged yet" },
];

function firstRelation<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function muscleLabel(muscle: MuscleGroup): string {
  return MUSCLE_LABELS[muscle];
}

function formatMovementPattern(value: string): string {
  return value.replace(/_/g, " ");
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function exerciseMuscles(exercise: Exercise): Set<MuscleGroup> {
  return new Set([...exercise.primary_muscles, ...exercise.secondary_muscles]);
}

function exerciseHeatmapCoverage(exercise: Exercise): Partial<Record<MuscleGroup, number>> {
  const coverage: Partial<Record<MuscleGroup, number>> = {};

  for (const muscle of exercise.secondary_muscles) {
    coverage[muscle] = Math.max(coverage[muscle] ?? 0, 1);
  }

  for (const muscle of exercise.primary_muscles) {
    coverage[muscle] = 2;
  }

  return coverage;
}

function groupHistory(rows: HistoryRow[]): SessionGroup[] {
  const groups = new Map<string, SessionGroup>();

  for (const row of rows) {
    const activity = firstRelation(row.activities);
    const sessionDate = activity?.start_time ?? row.created_at;
    const activityId = activity?.id ?? row.activity_id;
    const set: SetRecord = {
      id: row.id,
      activityId,
      sessionDate,
      setNumber: row.set_number,
      reps: row.reps,
      weight: row.weight,
      rpe: row.rpe,
      e1rm: computeE1RM(row.weight, row.reps),
    };

    const existing = groups.get(activityId);
    if (existing) {
      existing.sets.push(set);
      existing.bestE1RM = Math.max(existing.bestE1RM, set.e1rm);
      existing.totalVolume += set.weight * set.reps;
      continue;
    }

    groups.set(activityId, {
      activityId,
      sessionDate,
      sets: [set],
      bestE1RM: set.e1rm,
      totalVolume: set.weight * set.reps,
    });
  }

  return Array.from(groups.values())
    .map((session) => ({
      ...session,
      sets: session.sets.toSorted((a, b) => a.setNumber - b.setNumber),
    }))
    .sort((a, b) => new Date(b.sessionDate).getTime() - new Date(a.sessionDate).getTime());
}

function MuscleChip({
  muscle,
  tone = "muted",
}: {
  muscle: MuscleGroup;
  tone?: "primary" | "secondary" | "muted";
}) {
  const className =
    tone === "primary"
      ? "bg-accent-fill text-accent"
      : tone === "secondary"
        ? "border-line bg-fill text-soft"
        : "border-line bg-fill text-muted";

  return (
    <span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${className}`}>
      {muscleLabel(muscle)}
    </span>
  );
}

function ExerciseListItem({
  exercise,
  active,
  selectedMuscle,
  onSelect,
}: {
  exercise: Exercise;
  active: boolean;
  selectedMuscle: SelectedMuscle;
  onSelect: () => void;
}) {
  const primaryHit = selectedMuscle !== "all" && exercise.primary_muscles.includes(selectedMuscle);
  const secondaryHit = selectedMuscle !== "all" && exercise.secondary_muscles.includes(selectedMuscle);
  const hitLabel = primaryHit ? "Primary" : secondaryHit ? "Secondary" : exercise.category;

  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? "true" : undefined}
        className={`flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors ${active ? "bg-fill-strong" : "row-hover"}`}
      >
        <span className="min-w-0">
          <span className="block truncate text-[0.9375rem] font-medium">{exercise.name}</span>
          <span className="mt-0.5 block truncate text-[0.8125rem] text-muted">
            {exercise.primary_muscles.map(muscleLabel).join(", ")}
          </span>
        </span>
        <span className={`shrink-0 text-[0.8125rem] capitalize ${primaryHit ? "text-accent" : "text-muted"}`}>{hitLabel}</span>
      </button>
    </li>
  );
}

function ExerciseDetail({
  exercise,
}: {
  exercise: Exercise | null;
}) {
  if (!exercise) {
    return (
      <section className="card p-5">
        <div className="text-sm text-muted">Select an exercise to see what it hits.</div>
      </section>
    );
  }

  const heatmapCoverage = exerciseHeatmapCoverage(exercise);

  return (
    <section className="card p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-xl font-bold tracking-tight">{exercise.name}</h2>
          <div className="mt-1 text-sm capitalize text-muted">
            {exercise.equipment}, {exercise.category}, {formatMovementPattern(exercise.movement_pattern)}
          </div>
        </div>
        {exercise.is_custom && (
          <span className="w-fit rounded-full border border-line px-2.5 py-1 text-xs text-muted">Custom</span>
        )}
      </div>

      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        <div>
          <div className="text-[0.8125rem] text-muted">Primary</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {exercise.primary_muscles.map((muscle) => (
              <MuscleChip key={muscle} muscle={muscle} tone="primary" />
            ))}
          </div>
        </div>
        <div>
          <div className="text-[0.8125rem] text-muted">Secondary</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {exercise.secondary_muscles.length > 0 ? (
              exercise.secondary_muscles.map((muscle) => (
                <MuscleChip key={muscle} muscle={muscle} tone="secondary" />
              ))
            ) : (
              <span className="text-sm text-muted">None listed</span>
            )}
          </div>
        </div>
      </div>

      <div className="mt-5 border-t border-line pt-5">
        <div className="flex items-center justify-between gap-3">
          <h3 className="section-title">Where it hits</h3>
          <div className="flex items-center gap-3 text-xs text-muted">
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-accent" aria-hidden="true" />
              Primary
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-accent opacity-50" aria-hidden="true" />
              Secondary
            </span>
          </div>
        </div>
        <div className="mt-4 flex items-center justify-center gap-6">
          <MuscleHeatmap coverage={heatmapCoverage} size="full" />
          <MuscleHeatmap coverage={heatmapCoverage} size="full" showBack />
        </div>
      </div>

      {exercise.muscle_tags.length > 0 && (
        <div className="mt-5 border-t border-line pt-4">
          <div className="text-[0.8125rem] text-muted">Details</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {exercise.muscle_tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-fill px-2.5 py-1 text-xs text-muted"
              >
                {muscleTagLabel(tag)}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function HistoryPanel({
  selectedExercise,
  sessions,
  loading,
  units,
}: {
  selectedExercise: Exercise | null;
  sessions: SessionGroup[];
  loading: boolean;
  units: Units;
}) {
  const unit = weightUnit(units);
  const setCount = sessions.reduce((total, session) => total + session.sets.length, 0);
  const best = sessions.reduce<SetRecord | null>((currentBest, session) => {
    const sessionBest = session.sets.reduce<SetRecord | null>(
      (bestSet, set) => (!bestSet || set.e1rm > bestSet.e1rm ? set : bestSet),
      null
    );
    if (!sessionBest) return currentBest;
    return !currentBest || sessionBest.e1rm > currentBest.e1rm ? sessionBest : currentBest;
  }, null);

  return (
    <section className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="section-title">Your history</h2>
          <div className="mt-0.5 text-sm text-muted">
            {selectedExercise ? selectedExercise.name : "No exercise selected"}
          </div>
        </div>
        {setCount > 0 && (
          <span className="shrink-0 text-sm text-muted">
            {setCount} set{setCount === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {loading && <div className="mt-5 text-sm text-muted">Loading history…</div>}

      {!loading && selectedExercise && sessions.length === 0 && (
        <div className="mt-5 text-sm text-muted">No logged sets for this exercise yet.</div>
      )}

      {!loading && sessions.length > 0 && (
        <>
          <div className="mt-4 grid grid-cols-3 gap-4 border-b border-line pb-5">
            <Stat label="Sessions" value={sessions.length} />
            <Stat label="Best e1RM" value={best ? formatWeight(best.e1rm, units) : "—"} unit={best ? unit : undefined} />
            <Stat label="Last" value={new Date(sessions[0].sessionDate).toLocaleDateString("en-US", { month: "short", day: "numeric" })} />
          </div>

          <div className="mt-5 flex flex-col gap-5">
            {sessions.slice(0, 6).map((session) => (
              <div key={session.activityId}>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <Link href={`/activity/${session.activityId}`} className="text-sm font-medium hover:text-accent">
                    {formatDate(session.sessionDate)}
                  </Link>
                  <span className="text-xs text-muted">
                    {session.sets.length} set{session.sets.length === 1 ? "" : "s"}, {formatWeight(session.bestE1RM, units)} {unit} e1RM
                  </span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {session.sets.map((set) => (
                    <div key={set.id} className="grid grid-cols-[3.75rem_1fr_auto] gap-3 text-sm">
                      <span className="text-muted">Set {set.setNumber}</span>
                      <span>
                        {formatWeight(set.weight, units)} {unit} × {set.reps}
                        {set.rpe ? <span className="text-muted"> @ RPE {set.rpe}</span> : null}
                      </span>
                      <span className="text-right text-muted">{formatWeight(set.e1rm, units)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export function MuscleLookupClient() {
  const [query, setQuery] = useState("");
  const [selectedMuscle, setSelectedMuscle] = useState<SelectedMuscle>("all");
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("all");
  const [selectedExerciseId, setSelectedExerciseId] = useState<string | null>(null);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [units, setUnits] = useState<Units>("imperial");
  const [loadingExercises, setLoadingExercises] = useState(true);
  const [exerciseError, setExerciseError] = useState<string | null>(null);
  const [loggedExerciseIds, setLoggedExerciseIds] = useState<Set<string>>(() => new Set());
  const [historyFilterError, setHistoryFilterError] = useState<string | null>(null);
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const userIdRef = useRef<string | null>(null);
  const [authResolved, setAuthResolved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();

    async function loadExercises() {
      setLoadingExercises(true);
      setExerciseError(null);

      const [exerciseRes, authRes] = await Promise.all([
        supabase.from("exercises").select("*").order("name"),
        supabase.auth.getUser(),
      ]);

      if (cancelled) return;

      if (exerciseRes.error) {
        setExerciseError("Could not load exercises.");
        setLoadingExercises(false);
        return;
      }

      const nextExercises = (exerciseRes.data ?? []) as Exercise[];
      setExercises(nextExercises);
      setSelectedExerciseId((current) => current ?? nextExercises[0]?.id ?? null);

      const user = authRes.data.user;
      userIdRef.current = user?.id ?? null;
      setAuthResolved(true);

      if (user) {
        const profileRes = await supabase.from("profiles").select("units").eq("id", user.id).single();
        if (!cancelled && profileRes.data?.units) {
          setUnits(profileRes.data.units as Units);
        }
      }

      if (!cancelled) setLoadingExercises(false);
    }

    void loadExercises();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();

    async function loadLoggedExercises() {
      if (!authResolved || !userIdRef.current) {
        setLoggedExerciseIds(new Set());
        setHistoryFilterError(null);
        return;
      }

      setHistoryFilterError(null);

      const nextIds = new Set<string>();
      const pageSize = 1000;
      let from = 0;

      while (!cancelled) {
        const { data, error } = await supabase
          .from("session_sets")
          .select("exercise_id, created_at, activities!inner(type, user_id)")
          .eq("activities.type", "workout")
          .eq("activities.user_id", userIdRef.current)
          .order("created_at", { ascending: false })
          .range(from, from + pageSize - 1);

        if (cancelled) return;

        if (error) {
          setLoggedExerciseIds(new Set());
          setHistoryFilterError("Could not load logged exercise filters.");
          return;
        }

        for (const row of data ?? []) {
          if (row.exercise_id) nextIds.add(row.exercise_id);
        }

        if (!data || data.length < pageSize) break;
        from += pageSize;
      }

      if (!cancelled) setLoggedExerciseIds(nextIds);
    }

    void loadLoggedExercises();

    return () => {
      cancelled = true;
    };
  }, [authResolved]);

  const selectedExercise = useMemo(
    () => exercises.find((exercise) => exercise.id === selectedExerciseId) ?? null,
    [exercises, selectedExerciseId]
  );

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();

    async function loadHistory() {
      if (!selectedExerciseId || !authResolved || !userIdRef.current) {
        setHistoryRows([]);
        setLoadingHistory(false);
        return;
      }

      setLoadingHistory(true);
      setHistoryError(null);

      const queryBuilder = supabase
        .from("session_sets")
        .select("id, activity_id, set_number, reps, weight, rpe, created_at, activities!inner(id, start_time, type, user_id)")
        .eq("exercise_id", selectedExerciseId)
        .eq("activities.type", "workout")
        .eq("activities.user_id", userIdRef.current)
        .order("created_at", { ascending: false })
        .limit(80);

      const { data, error } = await queryBuilder;
      if (cancelled) return;

      if (error) {
        setHistoryRows([]);
        setHistoryError("Could not load exercise history.");
      } else {
        setHistoryRows((data ?? []) as HistoryRow[]);
      }
      setLoadingHistory(false);
    }

    void loadHistory();

    return () => {
      cancelled = true;
    };
  }, [selectedExerciseId, authResolved]);

  const canShowHistory = authResolved && !!userIdRef.current;

  const visibleExercises = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();

    return exercises
      .filter((exercise) => {
        const muscles = exerciseMuscles(exercise);
        const muscleMatch = selectedMuscle === "all" || muscles.has(selectedMuscle);
        if (!muscleMatch) return false;

        const isLogged = loggedExerciseIds.has(exercise.id);
        if (historyFilter === "logged" && !isLogged) return false;
        if (historyFilter === "not_logged" && isLogged) return false;

        if (!normalizedQuery) return true;

        const haystack = [
          exercise.name,
          exercise.equipment,
          exercise.category,
          formatMovementPattern(exercise.movement_pattern),
          ...exercise.primary_muscles.map(muscleLabel),
          ...exercise.secondary_muscles.map(muscleLabel),
          ...exercise.muscle_tags.map(muscleTagLabel),
        ]
          .join(" ")
          .toLowerCase();

        return haystack.includes(normalizedQuery);
      })
      .toSorted((a, b) => {
        if (selectedMuscle !== "all") {
          const aPrimary = a.primary_muscles.includes(selectedMuscle);
          const bPrimary = b.primary_muscles.includes(selectedMuscle);
          if (aPrimary !== bPrimary) return aPrimary ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      });
  }, [exercises, historyFilter, loggedExerciseIds, query, selectedMuscle]);

  const historySessions = useMemo(() => groupHistory(historyRows), [historyRows]);
  const selectedExerciseMuscles = selectedExercise ? exerciseMuscles(selectedExercise) : new Set<MuscleGroup>();

  return (
    <div className="page-shell flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Link
          href="/log"
          aria-label="Back to log"
          className="icon-btn shrink-0"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="size-4">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <h1 className="text-xl font-bold tracking-tight">Muscle lookup</h1>
      </div>

      <section className="card p-5">
        <label htmlFor="exercise-lookup-search" className="sr-only">
          Search exercises
        </label>
        <input
          id="exercise-lookup-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search exercises or muscles"
          className="field"
        />

        <div className="mt-4">
          <div className="text-[0.8125rem] text-muted">History</div>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Exercise history filter">
            {HISTORY_FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                aria-pressed={historyFilter === filter.value}
                onClick={() => setHistoryFilter(filter.value)}
                className="chip"
              >
                {filter.label}
              </button>
            ))}
          </div>
          {historyFilterError && <div className="mt-2 text-xs text-bad">{historyFilterError}</div>}
        </div>

        <div className="mt-4">
          <div className="text-[0.8125rem] text-muted">Muscles</div>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Muscle filter">
            <button
              type="button"
              aria-pressed={selectedMuscle === "all"}
              onClick={() => setSelectedMuscle("all")}
              className="chip"
            >
              All muscles
            </button>
            {MUSCLE_SECTIONS.flatMap((section) =>
              section.muscles.map((muscle) => (
                <button
                  key={`${section.label}-${muscle}`}
                  type="button"
                  aria-pressed={selectedMuscle === muscle}
                  onClick={() => setSelectedMuscle(muscle)}
                  className={`chip ${selectedExerciseMuscles.has(muscle) ? "font-semibold" : ""}`}
                >
                  {muscleLabel(muscle)}
                </button>
              ))
            )}
          </div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)] lg:items-start">
        <section className="card flex min-h-[22rem] flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 className="section-title">Exercises</h2>
            <div className="text-sm text-muted">
              {loadingExercises ? "Loading" : `${visibleExercises.length} of ${exercises.length}`}
            </div>
          </div>

          {exerciseError && <div className="p-4 text-sm text-bad">{exerciseError}</div>}

          {!exerciseError && loadingExercises && <div className="p-4 text-sm text-muted">Loading exercises…</div>}

          {!exerciseError && !loadingExercises && visibleExercises.length === 0 && (
            <div className="p-4 text-sm text-muted">No exercises found.</div>
          )}

          {!exerciseError && visibleExercises.length > 0 && (
            <ul className="flex max-h-[28rem] flex-col divide-y divide-line overflow-y-auto lg:max-h-[calc(100vh-19rem)]">
              {visibleExercises.map((exercise) => (
                <ExerciseListItem
                  key={exercise.id}
                  exercise={exercise}
                  active={exercise.id === selectedExerciseId}
                  selectedMuscle={selectedMuscle}
                  onSelect={() => setSelectedExerciseId(exercise.id)}
                />
              ))}
            </ul>
          )}
        </section>

        <div className="flex flex-col gap-4">
          <ExerciseDetail exercise={selectedExercise} />
          {historyError && (
            <div className="rounded-xl bg-bad-fill px-4 py-3 text-sm text-bad">
              {historyError}
            </div>
          )}
          <HistoryPanel
            selectedExercise={selectedExercise}
            sessions={canShowHistory ? historySessions : []}
            loading={loadingHistory}
            units={units}
          />
        </div>
      </div>
    </div>
  );
}
