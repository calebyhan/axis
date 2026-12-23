"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveWeeklyScheduleDay } from "@/app/(tabs)/settings/actions";
import { MiniHeatmap } from "@/components/heatmap/MiniHeatmap";
import { Section } from "@/components/settings/Section";
import type { SetSaveStatus } from "@/components/settings/save-status";
import { Select } from "@/components/ui/Select";
import { MUSCLE_GROUPS, type DayType, type MuscleGroup, type WeeklyScheduleRow } from "@/types";

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DAY_DISPLAY_ORDER = [6, 0, 1, 2, 3, 4, 5];

function muscleLabel(muscle: MuscleGroup): string {
  return muscle.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function isRestName(name: string): boolean {
  return name.trim().toLowerCase() === "rest";
}

function isRestDayType(dayType: DayType | undefined): boolean {
  return !dayType || isRestName(dayType.name);
}

function sortScheduleDayTypes(types: DayType[]): DayType[] {
  return types.toSorted((a, b) => {
    const aRest = isRestName(a.name);
    const bRest = isRestName(b.name);
    if (aRest !== bRest) return aRest ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

function findRestTypeId(types: DayType[], category: DayType["category"]): string | undefined {
  return types.find((dt) => dt.category === category && isRestName(dt.name))?.id;
}

export function ScheduleSettings({ schedule, dayTypes, setSaveStatus }: {
  schedule: WeeklyScheduleRow[];
  dayTypes: DayType[];
  setSaveStatus: SetSaveStatus;
}) {
  const { refresh } = useRouter();
  const workoutRestTypeId = findRestTypeId(dayTypes, "strength");
  const cardioRestTypeId = findRestTypeId(dayTypes, "run");
  const [planMaps, setPlanMaps] = useState<{ strength: Record<number, string>; cardio: Record<number, string> }>(() => {
    const strength: Record<number, string> = {};
    const cardio: Record<number, string> = {};
    for (const r of schedule) {
      if (r.day_type_id) strength[r.day_of_week] = r.day_type_id;
      if (r.cardio_day_type_id) cardio[r.day_of_week] = r.cardio_day_type_id;
    }
    return { strength, cardio };
  });

  async function persistScheduleRow(dayIndex: number, workoutVal: string | null, cardioVal: string | null) {
    setSaveStatus((prev) => ({ ...prev, error: null }));
    const { error } = await saveWeeklyScheduleDay({ day_of_week: dayIndex, day_type_id: workoutVal, cardio_day_type_id: cardioVal });
    if (error) {
      console.error("[settings] schedule save failed", error);
      setSaveStatus((prev) => ({ ...prev, error: "Failed to save schedule. Please try again." }));
      return false;
    }
    refresh();
    return true;
  }

  async function handleScheduleChange(dayIndex: number, val: string) {
    const previousWorkout = getWorkoutSelection(dayIndex);
    setPlanMaps((prev) => ({ ...prev, strength: { ...prev.strength, [dayIndex]: val } }));
    const ok = await persistScheduleRow(dayIndex, val || null, getCardioSelection(dayIndex) || null);
    if (!ok) setPlanMaps((prev) => ({ ...prev, strength: { ...prev.strength, [dayIndex]: previousWorkout } }));
  }

  async function handleCardioChange(dayIndex: number, val: string) {
    const previousCardio = getCardioSelection(dayIndex);
    setPlanMaps((prev) => ({ ...prev, cardio: { ...prev.cardio, [dayIndex]: val } }));
    const ok = await persistScheduleRow(dayIndex, getWorkoutSelection(dayIndex) || null, val || null);
    if (!ok) setPlanMaps((prev) => ({ ...prev, cardio: { ...prev.cardio, [dayIndex]: previousCardio } }));
  }

  function getWorkoutSelection(dayIndex: number): string {
    return planMaps.strength[dayIndex] ?? workoutRestTypeId ?? "";
  }

  function getCardioSelection(dayIndex: number): string {
    return planMaps.cardio[dayIndex] ?? cardioRestTypeId ?? "";
  }

  const strengthTypes = sortScheduleDayTypes(dayTypes.filter((dt) => dt.category === "strength"));
  const runTypes = sortScheduleDayTypes(dayTypes.filter((dt) => dt.category === "run"));
  const dayTypeById = new Map(dayTypes.map((dt) => [dt.id, dt]));
  const weeklyPlan = DAY_DISPLAY_ORDER.reduce(
    (summary, dayIdx) => {
      const strengthType = dayTypeById.get(getWorkoutSelection(dayIdx));
      const cardioType = dayTypeById.get(getCardioSelection(dayIdx));
      const hasStrength = strengthType?.category === "strength" && !isRestDayType(strengthType);
      const hasCardio = cardioType?.category === "run" && !isRestDayType(cardioType);

      if (hasStrength) {
        summary.strengthDays += 1;
        for (const muscle of strengthType.muscle_focus ?? []) {
          summary.muscleCoverage[muscle] = (summary.muscleCoverage[muscle] ?? 0) + 1;
        }
      }
      if (hasCardio) summary.cardioDays += 1;
      if (!hasStrength && !hasCardio) summary.fullRestDays += 1;
      if (hasStrength || hasCardio) summary.activeDays += 1;

      return summary;
    },
    {
      strengthDays: 0,
      cardioDays: 0,
      fullRestDays: 0,
      activeDays: 0,
      muscleCoverage: {} as Partial<Record<MuscleGroup, number>>,
    }
  );
  const focusedMuscles = MUSCLE_GROUPS
    .flatMap((muscle) => { const count = weeklyPlan.muscleCoverage[muscle] ?? 0; return count > 0 ? [{ muscle, count }] : []; })
    .sort((a, b) => b.count - a.count || muscleLabel(a.muscle).localeCompare(muscleLabel(b.muscle)))
    .slice(0, 6);

  return (
    <Section title="Weekly schedule">
    <div className="card px-4 py-3 sm:px-5">
      <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_minmax(0,1fr)] gap-2 pb-1 text-[0.8125rem] text-muted sm:grid-cols-[minmax(6rem,1fr)_minmax(0,11rem)_minmax(0,11rem)] sm:gap-3" aria-hidden="true">
        <span />
        <span className="px-3">Workout</span>
        <span className="px-3">Cardio</span>
      </div>
      {DAY_DISPLAY_ORDER.map((dayIdx) => (
        <div
          key={`schedule-day-${dayIdx}`}
          className="grid grid-cols-[2.5rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 py-1 sm:grid-cols-[minmax(6rem,1fr)_minmax(0,11rem)_minmax(0,11rem)] sm:gap-3"
        >
          <span className="text-[0.9375rem] font-medium">
            {DAY_NAMES[dayIdx].slice(0, 3)}<span className="hidden sm:inline">{DAY_NAMES[dayIdx].slice(3)}</span>
          </span>
          <div className="contents">
            <div className="min-w-0">
              <Select
                value={getWorkoutSelection(dayIdx)}
                options={strengthTypes.map((dt) => ({ value: dt.id, label: dt.name }))}
                placeholder="Rest"
                showEmptyOption={!strengthTypes.some((dt) => isRestName(dt.name))}
                ariaLabel={`${DAY_NAMES[dayIdx]} workout plan`}
                onChange={(val) => {
                  void handleScheduleChange(dayIdx, val);
                }}
              />
            </div>
            <div className="min-w-0">
              <Select
                value={getCardioSelection(dayIdx)}
                options={runTypes.map((dt) => ({ value: dt.id, label: dt.name }))}
                placeholder="Rest"
                showEmptyOption={!runTypes.some((dt) => isRestName(dt.name))}
                ariaLabel={`${DAY_NAMES[dayIdx]} cardio plan`}
                onChange={(val) => {
                  void handleCardioChange(dayIdx, val);
                }}
              />
            </div>
          </div>
        </div>
      ))}
    </div>

    <div className="flex flex-col gap-3">
      <div className="card p-5 flex items-center gap-4 lg:items-start">
        <MiniHeatmap coverage={weeklyPlan.muscleCoverage} />
        <div className="min-w-0 flex-1">
          <div className="text-[0.9375rem] font-medium">What this trains</div>
          <div className="mt-0.5 text-[0.8125rem] text-muted">
            {weeklyPlan.strengthDays} strength, {weeklyPlan.cardioDays} cardio, {weeklyPlan.fullRestDays} full rest
          </div>
          {focusedMuscles.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {focusedMuscles.map(({ muscle, count }) => (
                <span
                  key={muscle}
                  className="rounded-full bg-fill px-2.5 py-1 text-xs text-soft"
                >
                  {muscleLabel(muscle)} ×{count}
                </span>
              ))}
            </div>
          ) : (
            <div className="mt-1 text-xs text-muted">No strength focus scheduled.</div>
          )}
        </div>
      </div>
    </div>
    </Section>
  );
}
