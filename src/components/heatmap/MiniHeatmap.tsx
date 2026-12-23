import type { MuscleGroup } from "@/types";
import { MuscleHeatmap } from "./MuscleHeatmap";

interface Props {
  coverage: Partial<Record<MuscleGroup, number>>;
}

export function MiniHeatmap({ coverage }: Props) {
  return (
    <div className="flex gap-2">
      <MuscleHeatmap coverage={coverage} size="thumbnail" />
      <MuscleHeatmap coverage={coverage} size="thumbnail" showBack />
    </div>
  );
}
