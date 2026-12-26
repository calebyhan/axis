import Link from "next/link";
import type { ReactNode } from "react";
import { formatZonedDate } from "@/lib/time-zone";

export interface RowFact {
  label: string;
  value: string;
  /** Names the value on phones, where the label is hidden. */
  suffix?: string;
  /** Too much for one line on a phone. */
  wideOnly?: boolean;
}

interface Props {
  href: string;
  thumbnail: ReactNode;
  title: string;
  badge?: ReactNode;
  startTime: string;
  timeZone: string;
  headline: { value: string; unit?: string } | null;
  facts: RowFact[];
}

/** Shared feed row. Facts run inline on phones and line up as columns on wide screens. */
export function ActivityRow({ href, thumbnail, title, badge, startTime, timeZone, headline, facts }: Props) {
  return (
    <Link href={href} className="row-hover flex items-center gap-3 px-3.5 py-3.5 sm:gap-4 sm:px-5">
      <div className="flex size-14 shrink-0 sm:size-16 items-center justify-center overflow-hidden" aria-hidden="true">
        {thumbnail}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 lg:flex-row lg:items-center lg:gap-6">
        <div className="min-w-0 lg:flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[0.9375rem] font-semibold">{title}</span>
            {badge}
          </div>
          <div className="text-[0.8125rem] text-muted">
            {formatZonedDate(startTime, timeZone, { weekday: "short", month: "short", day: "numeric" })}
          </div>
        </div>
        <dl className="flex flex-wrap gap-x-2.5 text-[0.8125rem] text-soft lg:grid lg:grid-cols-[repeat(4,5.5rem)] lg:gap-x-0 lg:text-sm">
          {facts.map((fact) => (
            <div key={fact.label} className={fact.wideOnly ? "hidden lg:block" : ""}>
              <dt className="sr-only lg:not-sr-only lg:text-xs lg:text-faint">{fact.label}</dt>
              <dd className="tabular-nums">{fact.value}{fact.suffix && <span className="lg:hidden"> {fact.suffix}</span>}</dd>
            </div>
          ))}
        </dl>
      </div>
      {headline && (
        <div className="figure shrink-0 text-right text-2xl lg:w-28">
          {headline.value}
          {headline.unit && <span className="figure-unit">{headline.unit}</span>}
        </div>
      )}
    </Link>
  );
}
