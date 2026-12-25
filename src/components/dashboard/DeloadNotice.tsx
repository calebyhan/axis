import Link from "next/link";
import { EASY_WEEK_STEPS } from "@/lib/deload";
import type { DeloadNotice as Props } from "@/lib/queries/training-advice";

export function DeloadNotice({ reasons, targetTL, usualTL }: Props) {
  return (
    <section className="card p-5" aria-labelledby="deload-title">
      <div className="flex items-center justify-between gap-3">
        <h2 id="deload-title" className="section-title text-warn">Deload due</h2>
        <Link href="/stats" className="btn btn-sm shrink-0">Open Stats</Link>
      </div>
      <p className="mt-2 text-sm text-soft">{reasons.join(" ")}</p>
      <p className="mt-2 text-sm text-muted">
        {EASY_WEEK_STEPS}
        {targetTL !== null && usualTL !== null && ` Aim for a training load of about ${targetTL} this week. Your usual is ${usualTL}.`}
      </p>
    </section>
  );
}
