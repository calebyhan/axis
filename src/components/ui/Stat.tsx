import type { ReactNode } from "react";

interface StatProps {
  label: string;
  value: ReactNode;
  unit?: string;
  detail?: ReactNode;
  valueClassName?: string;
  size?: "md" | "lg";
}

/** One measured value. Sits directly on a card: do not wrap it in another box. */
export function Stat({ label, value, unit, detail, valueClassName = "", size = "md" }: StatProps) {
  return (
    <div className="min-w-0">
      <div className="text-[0.8125rem] leading-snug text-muted">{label}</div>
      <div className={`figure mt-1 whitespace-nowrap ${size === "lg" ? "text-[2rem]" : "text-2xl"} ${valueClassName}`}>
        {value}
        {unit && <span className="figure-unit">{unit}</span>}
      </div>
      {detail && <div className="mt-1 text-xs text-faint">{detail}</div>}
    </div>
  );
}

/** A single card holding a grid of `Stat`s. */
export function StatGroup({ children, className = "grid-cols-2 sm:grid-cols-4" }: { children: ReactNode; className?: string }) {
  return <div className={`card grid gap-x-4 gap-y-5 p-5 ${className}`}>{children}</div>;
}
