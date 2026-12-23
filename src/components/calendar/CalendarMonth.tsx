"use client";

interface Props {
  year: number;
  month: number;
  activeDays: Map<string, number>;
  badge?: string | null;
  today?: Date;
}

const DAY_LABELS = ["S", "M", "T", "W", "T", "F", "S"];

function dateKey(year: number, month: number, day: number) {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function CalendarMonth({ year, month, activeDays, badge, today = new Date() }: Props) {
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  const cells: (number | null)[] = [
    ...Array(firstDay.getDay()).fill(null),
    ...Array.from({ length: lastDay.getDate() }, (_, i) => i + 1),
  ];

  const monthLabel = firstDay.toLocaleString("default", { month: "long", year: "numeric" });

  return (
    <section className="card p-5" aria-label={monthLabel}>
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 className="section-title">{monthLabel}</h2>
        {badge && <span className="text-sm text-muted">{badge}</span>}
      </div>

      <div className="mb-1 grid grid-cols-7 gap-1" aria-hidden="true">
        {DAY_LABELS.map((l, i) => (
          <div key={i} className="text-center text-xs text-faint">
            {l}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, cellIdx) => {
          if (day === null) return <div key={`empty-${year}-${month}-${cellIdx}`} />;
          const key = dateKey(year, month, day);
          const isToday = year === today.getFullYear() && month === today.getMonth() && day === today.getDate();
          const count = activeDays.get(key) ?? 0;
          const tone =
            count >= 2
              ? "bg-accent text-[var(--on-accent)]"
              : count === 1
                ? "bg-[rgba(var(--accent-rgb),0.3)] text-white"
                : isToday
                  ? "text-white"
                  : "text-faint";

          return (
            <div
              key={key}
              aria-current={isToday ? "date" : undefined}
              className={`figure flex h-10 items-center justify-center rounded-lg text-base ${tone} ${
                isToday ? "ring-2 ring-inset ring-white" : ""
              }`}
            >
              {day}
            </div>
          );
        })}
      </div>
    </section>
  );
}
