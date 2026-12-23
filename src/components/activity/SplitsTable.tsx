"use client";

import type { ActivitySplits, Units } from "@/types";
import { resolveSplitsForUnits } from "@/lib/splits";
import { distanceUnit, formatPace } from "@/lib/units";

function formatElevDiff(m: number): string {
  const sign = m >= 0 ? "+" : "";
  return `${sign}${Math.round(m)}m`;
}

export function SplitsTable({ splits, units }: { splits: ActivitySplits; units: Units }) {
  const displaySplits = resolveSplitsForUnits(splits, units);

  if (!displaySplits.length) return null;

  const splitUnit = distanceUnit(units);
  const splitHeader = splitUnit === "mi" ? "Mi" : "Km";
  const hasGAP = displaySplits.some(
    (s) => s.average_grade_adjusted_speed != null && s.average_grade_adjusted_speed > 0
  );

  return (
    <div>
      <h2 className="section-title mb-2 px-1">Splits</h2>
      <div className="card overflow-x-auto">
        <div className="min-w-[20rem]">
        <div
          className={`grid px-4 pb-2 pt-3 text-xs text-muted border-b border-line ${
            hasGAP ? "grid-cols-5" : "grid-cols-4"
          }`}
        >
          <span>{splitHeader}</span>
          <span>Pace</span>
          {hasGAP && <span>GAP</span>}
          <span>Avg HR</span>
          <span>Elev</span>
        </div>
        {displaySplits.map((s) => {
          const paceSecsPerKm = s.average_speed > 0 ? 1000 / s.average_speed : null;
          const gapSecsPerKm =
            s.average_grade_adjusted_speed && s.average_grade_adjusted_speed > 0
              ? 1000 / s.average_grade_adjusted_speed
              : null;
          return (
            <div
              key={s.split}
              className={`grid px-4 py-2.5 text-sm tabular-nums border-b border-line last:border-0 ${
                hasGAP ? "grid-cols-5" : "grid-cols-4"
              }`}
            >
              <span className="text-muted">{s.split}</span>
              <span className="font-medium">
                {paceSecsPerKm ? formatPace(paceSecsPerKm, units) : "—"}
              </span>
              {hasGAP && (
                <span className="text-muted">
                  {gapSecsPerKm ? formatPace(gapSecsPerKm, units) : "—"}
                </span>
              )}
              <span>{s.average_heartrate ? `${Math.round(s.average_heartrate)}` : "—"}</span>
              <span className={s.elevation_difference < 0 ? "text-good" : "text-muted"}>
                {formatElevDiff(s.elevation_difference)}
              </span>
            </div>
          );
        })}
        </div>
      </div>
    </div>
  );
}
