import { MuscleHeatmap } from "@/components/heatmap/MuscleHeatmap";
import type { StrengthBalanceSummary } from "@/lib/strength-balance";
import type { MuscleGroup, MuscleHeatmapDetails } from "@/types";

interface Props {
  coverage: Partial<Record<MuscleGroup, number>>;
  details?: MuscleHeatmapDetails;
  totalSets?: number;
  strengthBalance?: StrengthBalanceSummary;
}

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

export function WeeklyMuscleCoverage({ coverage, details, totalSets, strengthBalance }: Props) {
  const activeMuscles = Object.entries(coverage)
    .filter((entry): entry is [MuscleGroup, number] => entry[1] > 0)
    .sort((a, b) => b[1] - a[1]);

  const actualSetCount = totalSets ?? activeMuscles.reduce((sum, [, count]) => sum + count, 0);

  return (
    <section className="card p-5" aria-labelledby="muscle-map-title">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="muscle-map-title" className="section-title">Muscles</h2>
        <div className="text-sm text-muted">
          {actualSetCount > 0
            ? `${actualSetCount} set${actualSetCount === 1 ? "" : "s"}, ${activeMuscles.length} group${activeMuscles.length === 1 ? "" : "s"}`
            : "No strength sets yet"}
        </div>
      </div>

      <div className="mt-5 flex items-center justify-center gap-6">
        <MuscleHeatmap coverage={coverage} details={details} tooltipContext="this week" size="full" />
        <MuscleHeatmap coverage={coverage} details={details} tooltipContext="this week" size="full" showBack />
      </div>

      {activeMuscles.length > 0 && (
        <div className="mt-5 flex flex-wrap gap-1.5">
          {activeMuscles.slice(0, 8).map(([muscle, count]) => (
            <span
              key={muscle}
              className="rounded-full bg-fill px-2.5 py-1 text-xs text-muted"
            >
              {MUSCLE_LABELS[muscle]} <span className="font-medium text-white">{count}</span>
            </span>
          ))}
        </div>
      )}

      {strengthBalance && strengthBalance.score !== null && (
        <div className="mt-5 border-t border-line pt-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-medium">Balance score</h3>
              <div className="mt-0.5 text-sm text-muted">{strengthBalance.label}</div>
            </div>
            <div className="figure text-[2rem]">{strengthBalance.score}</div>
          </div>
          {strengthBalance.nudges[0] && (
            <p className="mt-2 text-sm leading-relaxed text-muted">{strengthBalance.nudges[0].message}</p>
          )}
        </div>
      )}
    </section>
  );
}
