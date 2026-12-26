"use client";

import { useState, useMemo, type ReactNode } from "react";
import { formatZonedDate } from "@/lib/time-zone";
import { Segmented } from "@/components/ui/Segmented";
import { RunCard } from "./RunCard";
import { WorkoutCard } from "./WorkoutCard";
import type { Activity, MuscleGroup, Units } from "@/types";

type TypeFilter = "all" | "run" | "workout";
type DistanceFilter = "any" | "short" | "medium" | "long";

type WorkoutData = {
  coverage: Partial<Record<MuscleGroup, number>>;
  exerciseCount: number;
  totalVolume: number;
};

interface Props {
  activities: Activity[];
  workoutDataMap: Record<string, WorkoutData>;
  dayTypeNames: Record<string, string>;
  units: Units;
  timeZone: string;
}

// Muscle group chips grouped for compact display
const MUSCLE_GROUPS: { label: string; muscles: MuscleGroup[] }[] = [
  { label: "Chest", muscles: ["chest"] },
  { label: "Back", muscles: ["upper_back", "lats", "traps", "lower_back"] },
  { label: "Shoulders", muscles: ["front_delt", "lateral_delt", "rear_delt"] },
  { label: "Arms", muscles: ["biceps", "triceps", "forearm"] },
  { label: "Legs", muscles: ["quads", "hamstrings", "glutes", "calves", "hip_flexors", "adductors"] },
  { label: "Core", muscles: ["abs", "obliques"] },
];

function distanceKm(activity: Activity) {
  return activity.distance ? activity.distance / 1000 : null;
}

function matchesDistanceFilter(activity: Activity, filter: DistanceFilter, useMetric: boolean): boolean {
  if (filter === "any") return true;
  const km = distanceKm(activity);
  if (km === null) return false;
  const dist = useMetric ? km : km * 0.621371; // convert to miles if imperial
  if (filter === "short") return dist < (useMetric ? 5 : 3.1);
  if (filter === "medium") return dist >= (useMetric ? 5 : 3.1) && dist <= (useMetric ? 15 : 9.3);
  if (filter === "long") return dist > (useMetric ? 15 : 9.3);
  return true;
}


function workoutHasMuscleGroup(coverage: Partial<Record<MuscleGroup, number>>, muscles: MuscleGroup[]): boolean {
  return muscles.some((m) => (coverage[m] ?? 0) > 0);
}

function monthLabel(startTime: string, timeZone: string): string {
  return formatZonedDate(startTime, timeZone, { month: "long", year: "numeric" });
}

export function ActivityFeed({ activities, workoutDataMap, dayTypeNames, units, timeZone }: Props) {
  const useMetric = units === "metric";

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [distanceFilter, setDistanceFilter] = useState<DistanceFilter>("any");
  const [muscleFilter, setMuscleFilter] = useState<string | null>(null); // label from MUSCLE_GROUPS
  const [dayTypeFilter, setDayTypeFilter] = useState<string | null>(null); // day_type_id

  const [showFilters, setShowFilters] = useState(false);

  // derive unique day types present in data
  const availableDayTypes = useMemo(() => {
    const seen = new Map<string, string>();
    for (const a of activities) {
      if (a.type === "workout" && a.day_type_id && dayTypeNames[a.day_type_id]) {
        seen.set(a.day_type_id, dayTypeNames[a.day_type_id]);
      }
    }
    return Array.from(seen.entries()); // [id, name]
  }, [activities, dayTypeNames]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();

    return activities.filter((a) => {
      // type filter
      if (typeFilter === "run" && a.type !== "run" && a.type !== "manual_run") return false;
      if (typeFilter === "workout" && a.type !== "workout") return false;

      // run-specific filters
      if ((typeFilter === "run" || (typeFilter === "all" && (a.type === "run" || a.type === "manual_run")))) {
        if (a.type === "run" || a.type === "manual_run") {
          if (!matchesDistanceFilter(a, distanceFilter, useMetric)) return false;
        }
      }

      // workout-specific filters
      if (a.type === "workout") {
        if (muscleFilter !== null) {
          const group = MUSCLE_GROUPS.find((g) => g.label === muscleFilter);
          const coverage = workoutDataMap[a.id]?.coverage ?? {};
          if (!group || !workoutHasMuscleGroup(coverage, group.muscles)) return false;
        }
        if (dayTypeFilter !== null && a.day_type_id !== dayTypeFilter) return false;
      }

      // text search
      if (q) {
        const name = (a.name ?? "").toLowerCase();
        const date = formatZonedDate(a.start_time, timeZone, {
          weekday: "long", month: "long", day: "numeric", year: "numeric",
        }).toLowerCase();
        const typeLabel = a.type === "workout" ? "workout" : a.type === "manual_run" ? "manual run" : "run";
        const dayType = a.day_type_id ? (dayTypeNames[a.day_type_id] ?? "").toLowerCase() : "";
        if (!name.includes(q) && !date.includes(q) && !typeLabel.includes(q) && !dayType.includes(q)) return false;
      }

      return true;
    });
  }, [activities, typeFilter, distanceFilter, muscleFilter, dayTypeFilter, search, dayTypeNames, workoutDataMap, useMetric, timeZone]);

  const typeOptions: { value: TypeFilter; label: string }[] = [
    { value: "all", label: "All" },
    { value: "run", label: "Runs" },
    { value: "workout", label: "Workouts" },
  ];

  const distanceOptions: { value: DistanceFilter; label: string }[] = useMetric
    ? [
        { value: "any", label: "Any" },
        { value: "short", label: "< 5 km" },
        { value: "medium", label: "5 – 15 km" },
        { value: "long", label: "> 15 km" },
      ]
    : [
        { value: "any", label: "Any" },
        { value: "short", label: "< 3 mi" },
        { value: "medium", label: "3 – 9 mi" },
        { value: "long", label: "> 9 mi" },
      ];

  const showRunFilters = typeFilter === "run" || (typeFilter === "all");
  const showWorkoutFilters = typeFilter === "workout" || (typeFilter === "all");
  const hasRunsInData = activities.some((a) => a.type === "run" || a.type === "manual_run");
  const hasWorkoutsInData = activities.some((a) => a.type === "workout");
  const showRunFilterGroup = showRunFilters && hasRunsInData;
  const showWorkoutFilterGroup = showWorkoutFilters && hasWorkoutsInData;
  const scopedFilterCount = [
    distanceFilter !== "any",
    muscleFilter !== null,
    dayTypeFilter !== null,
  ].filter(Boolean).length;
  const hasActiveFilters = scopedFilterCount > 0 || search.trim() !== "" || typeFilter !== "all";

  // Activities arrive newest first, so consecutive runs of one month are complete groups.
  const months = filtered.reduce<{ label: string; activities: Activity[] }[]>((groups, activity) => {
    const label = monthLabel(activity.start_time, timeZone);
    const current = groups[groups.length - 1];
    if (current?.label === label) current.activities.push(activity);
    else groups.push({ label, activities: [activity] });
    return groups;
  }, []);

  function clearFilters() {
    setSearch("");
    setTypeFilter("all");
    setDistanceFilter("any");
    setMuscleFilter(null);
    setDayTypeFilter(null);
  }

  return (
    <div className="flex flex-col gap-5">
      <section aria-label="Activity filters" className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label htmlFor="activity-search" className="sr-only">Search activities</label>
          <input
            id="activity-search"
            type="search"
            placeholder="Search activities"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="field sm:flex-1"
          />
          <div className="flex gap-2">
            <Segmented
              ariaLabel="Activity type"
              className="flex-1 sm:flex-none"
              options={typeOptions}
              value={typeFilter}
              onChange={(next) => {
                setTypeFilter(next);
                setDistanceFilter("any");
                setMuscleFilter(null);
                setDayTypeFilter(null);
              }}
            />
            {(showRunFilterGroup || showWorkoutFilterGroup) && (
              <button
                type="button"
                aria-expanded={showFilters}
                aria-controls="activity-scoped-filters"
                onClick={() => setShowFilters((open) => !open)}
                className="btn shrink-0 text-sm"
              >
                Filters{scopedFilterCount > 0 ? ` (${scopedFilterCount})` : ""}
              </button>
            )}
          </div>
        </div>

        {showFilters && (showRunFilterGroup || showWorkoutFilterGroup) && (
          <div id="activity-scoped-filters" className="card grid gap-4 p-4 lg:grid-cols-3">
            {showRunFilterGroup && (
              <FilterGroup label="Run distance">
                {distanceOptions.map((opt) => (
                  <FilterChip key={opt.value} active={distanceFilter === opt.value} onClick={() => setDistanceFilter(opt.value)}>
                    {opt.label}
                  </FilterChip>
                ))}
              </FilterGroup>
            )}
            {showWorkoutFilterGroup && (
              <FilterGroup label="Muscle group">
                {MUSCLE_GROUPS.map((g) => (
                  <FilterChip key={g.label} active={muscleFilter === g.label} onClick={() => setMuscleFilter(muscleFilter === g.label ? null : g.label)}>
                    {g.label}
                  </FilterChip>
                ))}
              </FilterGroup>
            )}
            {showWorkoutFilterGroup && availableDayTypes.length > 0 && (
              <FilterGroup label="Day type">
                {availableDayTypes.map(([id, name]) => (
                  <FilterChip key={id} active={dayTypeFilter === id} onClick={() => setDayTypeFilter(dayTypeFilter === id ? null : id)}>
                    {name}
                  </FilterChip>
                ))}
              </FilterGroup>
            )}
          </div>
        )}

        {hasActiveFilters && (
          <div className="flex items-center justify-between gap-3 text-sm text-muted">
            <span aria-live="polite">{filtered.length} of {activities.length} activities</span>
            <button type="button" onClick={clearFilters} className="font-medium text-accent">
              Clear filters
            </button>
          </div>
        )}
      </section>

      {filtered.length === 0 ? (
        <p className="card p-6 text-center text-sm text-muted">No activities match these filters.</p>
      ) : (
        months.map((month) => (
          <section key={month.label} aria-label={month.label}>
            <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
              <h2 className="section-title">{month.label}</h2>
              <span className="text-sm text-muted">{month.activities.length}</span>
            </div>
            <div className="card divide-y divide-line overflow-hidden">
              {month.activities.map((activity) => {
                if (activity.type !== "workout") return <RunCard key={activity.id} activity={activity} units={units} timeZone={timeZone} />;
                const wd = workoutDataMap[activity.id] ?? { coverage: {}, exerciseCount: 0, totalVolume: 0 };
                return (
                  <WorkoutCard
                    key={activity.id}
                    activity={activity}
                    coverage={wd.coverage}
                    exerciseCount={wd.exerciseCount}
                    totalVolume={wd.totalVolume}
                    dayTypeName={activity.day_type_id ? dayTypeNames[activity.day_type_id] : undefined}
                    units={units}
                    timeZone={timeZone}
                  />
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

function FilterGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <div className="mb-2 text-[0.8125rem] text-muted">{label}</div>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className="chip">
      {children}
    </button>
  );
}
