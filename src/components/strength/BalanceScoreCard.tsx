import { formatBalanceCount, type StrengthBalanceSummary } from "@/lib/strength-balance";

interface Props {
  balance: StrengthBalanceSummary;
  contextLabel?: string;
  compact?: boolean;
  showInactiveAxes?: boolean;
  showNudge?: boolean;
}

function scoreTone(score: number | null): string {
  if (score === null) return "text-faint";
  if (score >= 80) return "text-good";
  if (score >= 60) return "text-warn";
  return "text-bad";
}

export function BalanceScoreCard({
  balance,
  contextLabel = "this week",
  compact = false,
  showInactiveAxes = true,
  showNudge = true,
}: Props) {
  const axes = showInactiveAxes ? balance.axes : balance.axes.filter((axis) => axis.score !== null);
  const topNudge = balance.nudges[0];

  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="section-title">Balance score</h3>
          <p className="mt-0.5 text-sm text-muted">{contextLabel}</p>
        </div>
        <div className="text-right">
          <div className={`figure text-[2rem] ${scoreTone(balance.score)}`}>
            {balance.score ?? "—"}
          </div>
          <div className="mt-1 text-[0.8125rem] text-muted">{balance.label}</div>
        </div>
      </div>

      {showNudge && topNudge && (
        <div className="mt-4 rounded-xl bg-warn-fill px-3.5 py-2.5 text-sm text-warn">
          {topNudge.message}
        </div>
      )}

      <div className={`mt-4 flex flex-col ${compact ? "gap-2.5" : "gap-3"}`}>
        {axes.map((axis) => {
          const total = axis.left + axis.right;
          const leftPct = total > 0 ? Math.max(8, Math.round((axis.left / total) * 100)) : 50;
          const rightPct = total > 0 ? Math.max(8, 100 - leftPct) : 50;
          const scoreLabel = axis.score === null ? "—" : String(axis.score);

          return (
            <div key={axis.id} className="min-w-0">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-soft">{axis.label}</span>
                <span className={`shrink-0 font-medium ${scoreTone(axis.score)}`}>{scoreLabel}</span>
              </div>
              <div className="mt-1.5 flex h-2 gap-0.5 overflow-hidden rounded-full">
                <div
                  className={axis.score === null ? "bg-fill-strong" : "bg-accent"}
                  style={{ width: `${leftPct}%` }}
                />
                <div
                  className={axis.score === null ? "bg-fill-strong" : "bg-[#D4D4D4]"}
                  style={{ width: `${rightPct}%` }}
                />
              </div>
              <div className="mt-1 flex justify-between gap-2 text-xs text-muted">
                <span className="min-w-0 truncate">
                  {axis.leftLabel} {formatBalanceCount(axis.left)}
                </span>
                <span className="min-w-0 truncate text-right">
                  {axis.rightLabel} {formatBalanceCount(axis.right)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
