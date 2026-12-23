"use client";

import { useRef, useState } from "react";
import { formatPaceSeconds, PACE_ZONE_NAMES } from "@/lib/pace-zones";
import { clampNumber } from "@/lib/zone-boundaries";

const ZONE_SEGMENT_COLORS = [
  "bg-sky-400/45",
  "bg-emerald-400/45",
  "bg-lime-400/45",
  "bg-amber-400/45",
  "bg-rose-400/45",
  "bg-fuchsia-400/45",
];

interface ZoneSegmentSummary {
  label: string;
  detail: string;
  colorClass: string;
}

export function hrSegments(boundaries: number[]): ZoneSegmentSummary[] {
  const segments: ZoneSegmentSummary[] = [];
  for (let index = 0; index <= boundaries.length; index += 1) {
    const min = index === 0 ? 0 : boundaries[index - 1];
    const max = boundaries[index];
    segments.push({
      label: `Z${index + 1}`,
      detail: max == null ? `${min}+ bpm` : `${min}-${max} bpm`,
      colorClass: ZONE_SEGMENT_COLORS[index],
    });
  }
  return segments;
}

export function paceSegments(boundaries: number[], paceUnit: string): ZoneSegmentSummary[] {
  const segments: ZoneSegmentSummary[] = [];
  for (let index = 0; index <= boundaries.length; index += 1) {
    const slowBoundary = boundaries[index - 1];
    const fastBoundary = boundaries[index];
    const range = index === 0
      ? `${formatPaceSeconds(fastBoundary)}+ ${paceUnit}`
      : index === boundaries.length
      ? `<${formatPaceSeconds(slowBoundary)} ${paceUnit}`
      : `${formatPaceSeconds(fastBoundary)}-${formatPaceSeconds(slowBoundary)} ${paceUnit}`;

    segments.push({
      label: `Z${index + 1}`,
      detail: `${PACE_ZONE_NAMES[index] ?? "Zone"} - ${range}`,
      colorClass: ZONE_SEGMENT_COLORS[index],
    });
  }
  return segments;
}

export function ZoneBoundaryBar({
  ariaLabel,
  boundaries,
  disabled,
  startLabel,
  endLabel,
  segments,
  summaryGridClassName,
  valueToPercent,
  percentToValue,
  formatValue,
  compactFormatValue,
  getAriaBounds,
  onChange,
}: {
  ariaLabel: string;
  boundaries: number[];
  disabled: boolean;
  startLabel: string;
  endLabel: string;
  segments: ZoneSegmentSummary[];
  summaryGridClassName: string;
  valueToPercent: (value: number) => number;
  percentToValue: (percent: number) => number;
  formatValue: (value: number) => string;
  compactFormatValue: (value: number) => string;
  getAriaBounds: (index: number) => { min: number; max: number };
  onChange: (index: number, value: number) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const positions = boundaries.map((boundary) => clampNumber(valueToPercent(boundary), 0, 100));
  const edges = [0, ...positions, 100];
  const laneTops = boundaries.length === 4 ? [0, 44, 132, 176] : [0, 42, 84, 168, 210];
  const barTop = boundaries.length === 4 ? 92 : 126;
  const barHeight = 30;
  const handleHeight = 32;
  const interfaceHeight = boundaries.length === 4 ? 216 : 250;

  function percentFromClientX(clientX: number): number {
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return clampNumber(((clientX - rect.left) / rect.width) * 100, 0, 100);
  }

  function nearestBoundaryIndex(percent: number): number {
    let nearestIndex = 0;
    let nearestDistance = Number.POSITIVE_INFINITY;
    positions.forEach((position, index) => {
      const distance = Math.abs(position - percent);
      if (distance < nearestDistance) {
        nearestIndex = index;
        nearestDistance = distance;
      }
    });
    return nearestIndex;
  }

  function updateBoundaryFromPointer(index: number, clientX: number) {
    onChange(index, percentToValue(percentFromClientX(clientX)));
  }

  function beginDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (disabled) return;

    const target = event.target as HTMLElement;
    const handle = target.closest<HTMLElement>("[data-boundary-index]");
    const bar = target.closest<HTMLElement>("[data-zone-boundary-bar]");
    if (!handle && !bar) return;

    event.preventDefault();
    const percent = percentFromClientX(event.clientX);
    const nextIndex = handle ? Number(handle.dataset.boundaryIndex) : nearestBoundaryIndex(percent);
    if (!Number.isInteger(nextIndex)) return;

    setDragIndex(nextIndex);
    rootRef.current?.setPointerCapture(event.pointerId);
    updateBoundaryFromPointer(nextIndex, event.clientX);
  }

  function continueDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (dragIndex == null) return;
    updateBoundaryFromPointer(dragIndex, event.clientX);
  }

  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (rootRef.current?.hasPointerCapture(event.pointerId)) {
      rootRef.current.releasePointerCapture(event.pointerId);
    }
    setDragIndex(null);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const direction = event.key === "ArrowRight" || event.key === "ArrowUp" || event.key === "PageUp"
      ? 1
      : event.key === "ArrowLeft" || event.key === "ArrowDown" || event.key === "PageDown"
      ? -1
      : null;
    if (!direction) return;

    event.preventDefault();
    const amount = event.key === "PageUp" || event.key === "PageDown" ? 5 : 1;
    onChange(index, percentToValue(positions[index] + direction * amount));
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        ref={rootRef}
        onPointerDown={beginDrag}
        onPointerMove={continueDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className={`relative select-none ${disabled ? "opacity-50" : "touch-none"}`}
        style={{ height: interfaceHeight }}
      >
        <div
          ref={barRef}
          data-zone-boundary-bar
          aria-label={ariaLabel}
          className="absolute inset-x-0 flex overflow-hidden rounded-full bg-fill"
          style={{ top: barTop, height: barHeight }}
        >
          {segments.map((segment, index) => (
            <div
              key={`${ariaLabel}-${segment.label}`}
              style={{ width: `${Math.max(0, edges[index + 1] - edges[index])}%` }}
              className={`flex min-w-0 shrink-0 items-center justify-center px-1 ${segment.colorClass}`}
            >
              <span className="truncate text-xs font-semibold text-soft">{segment.label}</span>
            </div>
          ))}
        </div>

        {boundaries.map((boundary, index) => {
          const bounds = getAriaBounds(index);
          const handleTop = laneTops[index] ?? 0;
          const handleCenter = handleTop + handleHeight / 2;
          const barCenter = barTop + barHeight / 2;
          const lineTop = Math.min(handleCenter, barCenter);
          const lineHeight = Math.abs(barCenter - handleCenter);
          const isDragging = dragIndex === index;

          return (
            <div key={`${ariaLabel}-${segments[index].label}`}>
              <span
                aria-hidden="true"
                style={{
                  left: `${positions[index]}%`,
                  top: lineTop,
                  height: lineHeight,
                }}
                className="pointer-events-none absolute z-0 w-px -translate-x-1/2 bg-fill-strong"
              />
              <button
                type="button"
                data-boundary-index={index}
                disabled={disabled}
                role="slider"
                aria-label={`${segments[index].label} to ${segments[index + 1].label} cutoff`}
                aria-valuemin={Math.round(bounds.min)}
                aria-valuemax={Math.round(bounds.max)}
                aria-valuenow={Math.round(boundary)}
                aria-valuetext={formatValue(boundary)}
                title={formatValue(boundary)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                style={{
                  left: `clamp(2.375rem, ${positions[index]}%, calc(100% - 2.375rem))`,
                  top: handleTop,
                }}
                className={`absolute z-10 flex h-8 w-[4.75rem] -translate-x-1/2 items-center justify-between gap-1 rounded-full border bg-raised px-2 text-left transition-colors disabled:pointer-events-none ${
                  isDragging ? "border-accent" : "border-line hover:border-line"
                }`}
              >
                <span className="text-xs font-semibold text-muted">{segments[index].label}-{index + 2}</span>
                <span className="text-xs font-semibold text-white">{compactFormatValue(boundary)}</span>
              </button>
            </div>
          );
        })}
      </div>

      <div className={`flex justify-between px-1 text-xs text-muted ${disabled ? "opacity-50" : ""}`}>
        <span>{startLabel}</span>
        <span>{endLabel}</span>
      </div>

      <div className={`grid gap-x-3 gap-y-2 ${summaryGridClassName}`}>
        {segments.map((segment) => (
          <div key={`${ariaLabel}-${segment.label}-summary`} className="min-w-0">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className={`h-2 w-2 shrink-0 rounded-full ${segment.colorClass}`} />
              <span className="truncate text-xs font-medium text-soft">{segment.label}</span>
            </div>
            <div className="mt-0.5 truncate text-xs text-muted">{segment.detail}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
