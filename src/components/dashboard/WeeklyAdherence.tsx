import type { AdherenceWeek } from "@/lib/adherence";

interface Props {
  adherence: AdherenceWeek;
}

/** One segment per planned session, so the bar shows the shape of the week and not just a percentage. */
export function WeeklyAdherence({ adherence }: Props) {
  const { summary } = adherence;

  if (summary.planned === 0) {
    return <p className="mt-6 text-sm text-muted">No planned sessions this week.</p>;
  }

  const done = summary.completed + summary.swapped;
  const segments = [
    ...Array<string>(summary.completed).fill("bg-accent"),
    ...Array<string>(summary.swapped).fill("bg-accent opacity-60"),
    ...Array<string>(summary.missed).fill("bg-bad"),
    ...Array<string>(summary.pending).fill("bg-fill-strong"),
  ];
  const exceptions = [
    summary.swapped > 0 ? `${summary.swapped} swapped` : null,
    summary.missed > 0 ? `${summary.missed} missed` : null,
    summary.pending > 0 ? `${summary.pending} to go` : null,
  ].filter(Boolean).join(", ");

  return (
    <div className="mt-6">
      <div className="flex gap-1" aria-hidden="true">
        {segments.map((tone, index) => (
          <span key={index} className={`h-2 flex-1 rounded-full ${tone}`} />
        ))}
      </div>
      <div className="mt-2.5 flex items-baseline justify-between gap-4 text-sm">
        <span className="text-soft">{done} of {summary.planned} planned sessions done</span>
        <span className="text-muted">{exceptions}</span>
      </div>
    </div>
  );
}
