"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { FocusEvent, PointerEvent } from "react";
import type { MuscleGroup, MuscleHeatmapDetails } from "@/types";
import { BACK_MUSCLES, FRONT_MUSCLES, MIRROR_TRANSFORM, SILHOUETTE, VIEW_BOX, type MuscleShape } from "./bodyShapes";

interface Props {
  coverage: Partial<Record<MuscleGroup, number>>;
  size?: "thumbnail" | "full";
  showBack?: boolean;
  details?: MuscleHeatmapDetails;
  tooltipContext?: string;
}

type ActiveTooltip = {
  muscle: MuscleGroup;
  x: number;
  y: number;
};

type MuscleHandlers = {
  onPointerDown: (event: PointerEvent<SVGGElement>) => void;
  onPointerEnter: (muscle: MuscleGroup, event: PointerEvent<SVGGElement>) => void;
  onPointerMove: (muscle: MuscleGroup, event: PointerEvent<SVGGElement>) => void;
  onPointerLeave: () => void;
  onFocus: (muscle: MuscleGroup, event: FocusEvent<SVGGElement>) => void;
  onBlur: () => void;
};

const BODY = "#222222";
const UNTRAINED = "#333333";
const LOWEST_TINT = "#262626";
/** Even one set should be visible next to the most-trained muscle. */
const MIN_TINT_PERCENT = 30;
const TOOLTIP_LIMIT = 6;
const TOOLTIP_OFFSET = 10;
const TOOLTIP_MARGIN = 8;

const MUSCLE_LABELS: Record<MuscleGroup, string> = {
  chest: "Chest",
  front_delt: "Front delts",
  lateral_delt: "Lateral delts",
  rear_delt: "Rear delts",
  triceps: "Triceps",
  biceps: "Biceps",
  forearm: "Forearms",
  upper_back: "Upper back",
  lats: "Lats",
  traps: "Traps",
  lower_back: "Lower back",
  glutes: "Glutes",
  quads: "Quads",
  hamstrings: "Hamstrings",
  calves: "Calves",
  hip_flexors: "Hip flexors",
  adductors: "Adductors",
  abs: "Abs",
  obliques: "Obliques",
};

// Mixes the CSS accent variable so the map follows the user's accent color without a prop.
function muscleColor(count: number, max: number): string {
  if (count <= 0 || max <= 0) return UNTRAINED;

  const share = Math.min(count / max, 1);
  const percent = Math.round(MIN_TINT_PERCENT + (100 - MIN_TINT_PERCENT) * share);
  return `color-mix(in srgb, var(--accent) ${percent}%, ${LOWEST_TINT})`;
}

/** Draws the left half as authored, then its mirror image. */
function Mirrored({ paths }: { paths: string[] }) {
  const half = paths.map((d) => <path key={d} d={d} />);
  return (
    <>
      {half}
      <g transform={MIRROR_TRANSFORM}>{half}</g>
    </>
  );
}

function renderMuscles(
  shapes: MuscleShape[],
  colorFor: (muscle: MuscleGroup) => string,
  idPrefix: string,
  interactive: boolean,
  activeMuscle: MuscleGroup | null,
  handlers: MuscleHandlers
) {
  return shapes.map((shape) => (
    <g
      key={shape.muscle}
      id={`${idPrefix}-${shape.muscle}`}
      data-muscle={shape.muscle}
      fill={colorFor(shape.muscle)}
      stroke={activeMuscle === shape.muscle ? "#FFFFFF" : "none"}
      strokeWidth={2}
      strokeLinejoin="round"
      tabIndex={interactive ? 0 : undefined}
      aria-label={interactive ? MUSCLE_LABELS[shape.muscle] : undefined}
      onPointerEnter={interactive ? (event) => handlers.onPointerEnter(shape.muscle, event) : undefined}
      onPointerMove={interactive ? (event) => handlers.onPointerMove(shape.muscle, event) : undefined}
      onPointerDown={interactive ? handlers.onPointerDown : undefined}
      onPointerLeave={interactive ? handlers.onPointerLeave : undefined}
      onFocus={interactive ? (event) => handlers.onFocus(shape.muscle, event) : undefined}
      onBlur={interactive ? handlers.onBlur : undefined}
      style={interactive ? { cursor: "help", WebkitTapHighlightColor: "transparent", outline: "none" } : undefined}
    >
      <Mirrored paths={shape.paths} />
    </g>
  ));
}

function getPointerPosition(event: PointerEvent<SVGGElement>): { x: number; y: number } {
  return {
    x: event.clientX,
    y: event.clientY,
  };
}

function getFocusPosition(event: FocusEvent<SVGGElement>): { x: number; y: number } {
  const groupRect = event.currentTarget.getBoundingClientRect();

  return {
    x: groupRect.left + groupRect.width / 2,
    y: groupRect.top + groupRect.height / 2,
  };
}

function getTooltipPosition(
  anchor: ActiveTooltip,
  tooltip: HTMLDivElement
): { left: number; top: number } {
  const rect = tooltip.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const prefersLeft = anchor.x > viewportWidth / 2;
  const minLeft = TOOLTIP_MARGIN;
  const maxLeft = viewportWidth - rect.width - TOOLTIP_MARGIN;
  const minTop = TOOLTIP_MARGIN;
  const maxTop = viewportHeight - rect.height - TOOLTIP_MARGIN;
  const unclampedLeft = prefersLeft ? anchor.x - rect.width - TOOLTIP_OFFSET : anchor.x + TOOLTIP_OFFSET;
  const unclampedTop = anchor.y - rect.height / 2;

  return {
    left: Math.min(Math.max(unclampedLeft, minLeft), Math.max(minLeft, maxLeft)),
    top: Math.min(Math.max(unclampedTop, minTop), Math.max(minTop, maxTop)),
  };
}

function formatSetCount(count: number, context?: string): string {
  const suffix = context ? ` ${context}` : "";
  return `${count} set${count === 1 ? "" : "s"}${suffix}`;
}

function formatEmptyCount(context?: string): string {
  return context ? `No sets ${context}` : "No sets logged";
}

export function MuscleHeatmap({
  coverage,
  size = "full",
  showBack = false,
  details: tooltipDetails,
  tooltipContext,
}: Props) {
  const reactId = useId();
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [activeTooltip, setActiveTooltip] = useState<ActiveTooltip | null>(null);
  const idPrefix = `muscle-map-${reactId.replace(/:/g, "")}`;
  const max = Math.max(1, ...Object.values(coverage).filter((v): v is number => typeof v === "number" && Number.isFinite(v)));
  const countFor = (muscle: MuscleGroup) => {
    const count = coverage[muscle] ?? 0;
    return Number.isFinite(count) ? count : 0;
  };
  const c = (muscle: MuscleGroup) => muscleColor(countFor(muscle), max);
  const width = size === "thumbnail" ? 40 : 109;
  const height = size === "thumbnail" ? 88 : 240;
  const muscles = showBack ? BACK_MUSCLES : FRONT_MUSCLES;
  const interactive = Boolean(tooltipDetails || tooltipContext);
  const activeMuscle = activeTooltip?.muscle ?? null;
  const tooltipItems = activeMuscle ? tooltipDetails?.[activeMuscle]?.items ?? [] : [];
  const tooltipTags = activeMuscle ? tooltipDetails?.[activeMuscle]?.tags ?? [] : [];
  const visibleTooltipItems = tooltipItems.slice(0, TOOLTIP_LIMIT);
  const visibleTooltipText = visibleTooltipItems.join("\n");
  const visibleTooltipTagText = tooltipTags.map((tag) => `${tag.label}:${tag.sets}`).join("\n");
  const hiddenTooltipCount = Math.max(0, tooltipItems.length - visibleTooltipItems.length);
  const activeCount = activeMuscle ? countFor(activeMuscle) : 0;

  useLayoutEffect(() => {
    if (!activeTooltip) return;

    const tooltip = tooltipRef.current;
    if (!tooltip) return;

    const nextPosition = getTooltipPosition(activeTooltip, tooltip);
    tooltip.style.left = `${nextPosition.left}px`;
    tooltip.style.top = `${nextPosition.top}px`;
    tooltip.style.visibility = "visible";
  }, [activeTooltip, activeCount, hiddenTooltipCount, tooltipContext, visibleTooltipText, visibleTooltipTagText]);

  const handlers: MuscleHandlers = {
    onPointerDown: (event) => {
      event.preventDefault();
    },
    onPointerEnter: (muscle, event) => {
      setActiveTooltip({ muscle, ...getPointerPosition(event) });
    },
    onPointerMove: (muscle, event) => {
      setActiveTooltip({ muscle, ...getPointerPosition(event) });
    },
    onPointerLeave: () => {
      setActiveTooltip(null);
    },
    onFocus: (muscle, event) => {
      setActiveTooltip({ muscle, ...getFocusPosition(event) });
    },
    onBlur: () => {
      setActiveTooltip(null);
    },
  };

  return (
    <div className="relative inline-flex shrink-0" style={{ width, height }}>
      <svg
        aria-hidden={interactive ? undefined : true}
        aria-label={interactive ? `${showBack ? "Back" : "Front"} muscle heatmap` : undefined}
        role={interactive ? "img" : undefined}
        viewBox={VIEW_BOX}
        width={width}
        height={height}
        xmlns="http://www.w3.org/2000/svg"
        shapeRendering="geometricPrecision"
      >
        <g fill={BODY}>
          <Mirrored paths={SILHOUETTE} />
        </g>
        {renderMuscles(muscles, c, idPrefix, interactive, activeMuscle, handlers)}
      </svg>

      {activeTooltip && typeof document !== "undefined" && createPortal(
        <div
          ref={tooltipRef}
          className="pointer-events-none fixed z-50 w-max rounded-lg bg-raised px-3 py-2 text-left"
          style={{
            left: 0,
            top: 0,
            maxHeight: "calc(100vh - 16px)",
            maxWidth: "min(16rem, calc(100vw - 16px))",
            visibility: "hidden",
          }}
        >
          <div className="text-xs font-semibold text-white">{MUSCLE_LABELS[activeTooltip.muscle]}</div>
          <div className="mt-0.5 text-xs text-muted">
            {activeCount > 0 ? formatSetCount(activeCount, tooltipContext) : formatEmptyCount(tooltipContext)}
          </div>
          {tooltipTags.length > 0 && (
            <div className="mt-2 flex flex-col gap-1 border-t border-line pt-2">
              {tooltipTags.map((tag) => (
                <div key={tag.label} className="flex items-center justify-between gap-3 text-xs leading-snug">
                  <span className="text-soft">{tag.label}</span>
                  <span className="shrink-0 text-faint">{formatSetCount(tag.sets)}</span>
                </div>
              ))}
            </div>
          )}
          {visibleTooltipItems.length > 0 && (
            <div className="mt-2 flex flex-col gap-1">
              {visibleTooltipItems.map((item) => (
                <div key={item} className="max-w-56 truncate text-xs leading-snug text-soft">
                  {item}
                </div>
              ))}
              {hiddenTooltipCount > 0 && (
                <div className="text-xs text-faint">+{hiddenTooltipCount} more</div>
              )}
            </div>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}
