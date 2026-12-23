const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Turns a `YYYY-MM-DD` key into `Dec 5`. Parsed by hand because `new Date(key)` shifts the day by timezone. */
export function formatChartDate(value: unknown): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(value));
  if (!match) return String(value);
  return `${MONTHS[Number(match[1]) - 1]} ${Number(match[2])}`;
}

export const CHART_ACCENT = "var(--accent)";
/** Second series. Neutral so it never collides with the user's accent color. */
export const CHART_SECONDARY = "#D4D4D4";

export const CHART_GRID_PROPS = { vertical: false, stroke: "rgba(255, 255, 255, 0.08)" };
export const CHART_TICK = { fill: "#858585", fontSize: 11 };

export const CHART_TOOLTIP_PROPS = {
  contentStyle: {
    background: "#1F1F1F",
    border: "0",
    borderRadius: 12,
    color: "#FFFFFF",
    fontSize: 13,
    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.5)",
  },
  itemStyle: { color: "#FFFFFF" },
  labelStyle: { color: "#A3A3A3" },
  labelFormatter: (label: unknown) => formatChartDate(label),
  cursor: { fill: "rgba(255, 255, 255, 0.05)", stroke: "transparent" },
};

export const CHART_LINE_TOOLTIP_PROPS = {
  ...CHART_TOOLTIP_PROPS,
  cursor: { stroke: "rgba(255, 255, 255, 0.2)", strokeWidth: 1 },
};
