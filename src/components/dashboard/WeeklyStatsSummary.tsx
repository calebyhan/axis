import type { AdherenceWeek } from "@/lib/adherence";
import type { Units } from "@/types";
import { Stat } from "@/components/ui/Stat";
import { formatDistance, formatWeight, distanceUnit, weightUnit } from "@/lib/units";
import { WeeklyAdherence } from "./WeeklyAdherence";

interface Props {
  runDistance: number;
  sessionCount: number;
  totalVolume: number;
  weightDelta: number | null;
  units: Units;
  adherence: AdherenceWeek;
}

export function WeeklyStatsSummary({
  runDistance,
  sessionCount,
  totalVolume,
  weightDelta,
  units,
  adherence,
}: Props) {
  // Deliberately uncolored: whether a gain is good depends on the athlete's goal.
  const weightChange = weightDelta === null
    ? "—"
    : `${weightDelta >= 0 ? "+" : "−"}${formatWeight(Math.abs(weightDelta), units)}`;

  return (
    <section className="card p-5" aria-labelledby="this-week-title">
      <h2 id="this-week-title" className="section-title">This week</h2>
      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
        <Stat
          size="lg"
          label="Distance"
          value={runDistance > 0 ? formatDistance(runDistance, units) : "—"}
          unit={runDistance > 0 ? distanceUnit(units) : undefined}
        />
        <Stat size="lg" label="Sessions" value={sessionCount} />
        <Stat size="lg" label="Volume" value={formatWeight(totalVolume, units)} unit={weightUnit(units)} />
        <Stat
          size="lg"
          label="Weight change"
          value={weightChange}
          unit={weightDelta !== null ? weightUnit(units) : undefined}
        />
      </div>
      <WeeklyAdherence adherence={adherence} />
    </section>
  );
}
