import type { Activity, BestEffort, Units } from "@/types";
import { computeRunTrainingLoad } from "@/lib/training-load";
import { formatDistance, formatPace, distanceUnit } from "@/lib/units";
import { ActivityRow, type RowFact } from "./ActivityRow";
import { PolylinePreview } from "./PolylinePreview";

function formatDuration(secs: number | null): string {
  if (!secs) return "—";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function medalCount(efforts: BestEffort[] | null): number {
  return efforts?.filter((effort) => effort.pr_rank != null && effort.pr_rank >= 1 && effort.pr_rank <= 3).length ?? 0;
}

function formatLoad(load: number): string {
  return Number.isInteger(load) ? String(load) : load.toFixed(1);
}

interface Props {
  activity: Activity;
  units: Units;
  timeZone: string;
}

export function RunCard({ activity, units, timeZone }: Props) {
  const distanceKm = activity.distance ? activity.distance / 1000 : null;
  const distanceDisplay = distanceKm !== null ? formatDistance(distanceKm, units) : null;
  const medals = medalCount(activity.best_efforts);
  const runLoad = computeRunTrainingLoad(activity);

  const facts: RowFact[] = [
    { label: "Time", value: formatDuration(activity.duration) },
    { label: "Pace", value: formatPace(activity.avg_pace, units) },
  ];
  if (activity.avg_heartrate) facts.push({ label: "Avg HR", value: `${Math.round(activity.avg_heartrate)} bpm` });
  if (runLoad > 0) facts.push({ label: "Load", value: formatLoad(runLoad), wideOnly: true });

  return (
    <ActivityRow
      href={`/activity/${activity.id}`}
      thumbnail={(
        <div className="flex h-full w-full items-center justify-center rounded-xl bg-fill">
          {activity.summary_polyline ? <PolylinePreview polyline={activity.summary_polyline} /> : <RunGlyph />}
        </div>
      )}
      title={activity.type === "manual_run" ? "Manual run" : activity.name ?? "Run"}
      badge={medals > 0 ? (
        <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-warn">
          <span className="size-1.5 rounded-full bg-warn" aria-hidden="true" />
          {medals}<span className="sr-only sm:not-sr-only">{medals === 1 ? " medal" : " medals"}</span>
        </span>
      ) : undefined}
      startTime={activity.start_time}
      timeZone={timeZone}
      headline={distanceDisplay ? { value: distanceDisplay, unit: distanceUnit(units) } : null}
      facts={facts}
    />
  );
}

function RunGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className="size-6 text-faint">
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  );
}
