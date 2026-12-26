import { MiniHeatmap } from "@/components/heatmap/MiniHeatmap";
import { ActivityRow, type RowFact } from "./ActivityRow";
import type { Activity, MuscleGroup, Units } from "@/types";
import { formatWeight, weightUnit } from "@/lib/units";

function formatDuration(secs: number | null): string {
  if (!secs) return "—";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

interface Props {
  activity: Activity;
  coverage?: Partial<Record<MuscleGroup, number>>;
  exerciseCount?: number;
  totalVolume?: number;
  dayTypeName?: string;
  units: Units;
  timeZone: string;
}

const EMPTY_COVERAGE: Partial<Record<import("@/types").MuscleGroup, number>> = {};

export function WorkoutCard({ activity, coverage = EMPTY_COVERAGE, exerciseCount, totalVolume, dayTypeName, units, timeZone }: Props) {
  const facts: RowFact[] = [{ label: "Time", value: formatDuration(activity.duration) }];
  if (exerciseCount) facts.push({ label: "Exercises", value: String(exerciseCount), suffix: exerciseCount === 1 ? "exercise" : "exercises" });
  if (activity.avg_heartrate) facts.push({ label: "Avg HR", value: `${Math.round(activity.avg_heartrate)} bpm`, wideOnly: true });

  return (
    <ActivityRow
      href={`/activity/${activity.id}`}
      thumbnail={<div className="scale-[0.63] sm:scale-[0.72]"><MiniHeatmap coverage={coverage} /></div>}
      title={dayTypeName ? `${dayTypeName} workout` : "Workout"}
      startTime={activity.start_time}
      timeZone={timeZone}
      headline={totalVolume ? { value: formatWeight(totalVolume, units), unit: weightUnit(units) } : null}
      facts={facts}
    />
  );
}
