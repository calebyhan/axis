"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ChecklistDay, ChecklistSlot } from "@/lib/checklist";
import type { DayType } from "@/types";
import { upsertOverride, deleteOverride } from "@/app/(tabs)/dashboard/actions";

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

interface Props {
  items: ChecklistDay[];
  dayTypes: DayType[];
  todayKey: string;
}

type SlotState = "done" | "pending" | "override-done" | "override-pending";
type SlotTone = "default" | "rest" | "skip";

function getSlotState(slot: ChecklistSlot, dayPassed: boolean): SlotState {
  // Skip override: completed once day has passed, silver until then
  if (slot.isOverridden && slot.effective === null) {
    return dayPassed ? "override-done" : "override-pending";
  }

  const effectiveType = slot.isOverridden ? slot.effective : slot.planned;
  const isRest = effectiveType?.name === "Rest";
  const isDone = !!slot.matched || (isRest && dayPassed);

  if (slot.isOverridden) return isDone ? "override-done" : "override-pending";
  return isDone ? "done" : "pending";
}

function getSlotTone(slot: ChecklistSlot): SlotTone {
  if (slot.isOverridden && slot.effective === null) return "skip";
  if ((slot.effective ?? slot.planned).name === "Rest") return "rest";
  return "default";
}

function Pill({
  slot,
  dayPassed,
  onClick,
}: {
  slot: ChecklistSlot;
  dayPassed: boolean;
  onClick: () => void;
}) {
  const state = getSlotState(slot, dayPassed);
  const tone = getSlotTone(slot);
  const isSkip = slot.isOverridden && slot.effective === null;
  const label = isSkip ? "Skip" : (slot.effective?.name ?? slot.planned.name);

  const base =
    "inline-flex min-h-8 min-w-0 items-center gap-1.5 rounded-full px-3 text-[0.8125rem] font-medium transition-colors";
  const isRest = tone === "rest" && !slot.isOverridden;
  const cls = isRest
    ? `${base} text-faint hover:text-white`
    : state === "done"
      ? `${base} bg-accent-fill text-accent`
      : state === "override-done"
        ? `${base} bg-warn-fill text-warn`
        : `${base} bg-fill ${state === "override-pending" ? "text-warn" : "text-soft"} hover:bg-fill-strong`;

  const showCheck = (state === "done" && !isRest) || (state === "override-done" && !isSkip);
  const showSkipIcon = isSkip && state === "override-done";

  return (
    <button type="button" onClick={onClick} className={cls} aria-label={`Change ${slot.kind} plan: ${label}`}>
      {showCheck && (
        <svg aria-hidden="true" viewBox="0 0 10 8" fill="none" className="w-2.5 h-2 shrink-0">
          <path
            d="M1 4l2.5 2.5L9 1"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {showSkipIcon && (
        <svg aria-hidden="true" viewBox="0 0 10 2" fill="none" className="w-2.5 h-1 shrink-0">
          <path d="M1 1h8" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
        </svg>
      )}
      {label}
    </button>
  );
}

interface ModalProps {
  slot: ChecklistSlot;
  dayName: string;
  dayTypes: DayType[];
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onSelect: (dayTypeId: string | null) => void;
  onReset: () => void;
}

function OverrideModal({ slot, dayName, dayTypes, isPending, error, onClose, onSelect, onReset }: ModalProps) {
  const relevantTypes = dayTypes.filter(
    (dt) => dt.category === slot.planned.category && dt.name !== "Rest"
  );

  const currentTypeId = slot.isOverridden
    ? (slot.effective?.id ?? null)
    : slot.planned.id;

  const isSkipSelected = slot.isOverridden && slot.effective === null;

  return (
    <dialog open aria-labelledby="schedule-override-title" className="fixed inset-0 z-50 m-0 p-0 border-0 max-w-none max-h-none w-full h-full flex items-end lg:items-center justify-center bg-black/70">
      <div className="absolute inset-0" aria-hidden="true" onClick={onClose} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }} />
      <div
        className="relative z-10 w-full lg:max-w-sm rounded-t-3xl lg:rounded-3xl bg-raised p-5 lg:pb-5"
        style={{ paddingBottom: "max(2rem, calc(env(safe-area-inset-bottom, 0px) + 1rem))" }}
      >
        <div className="flex items-center justify-between mb-4">
          <div>
            <p className="text-sm text-muted">{dayName}</p>
            <p id="schedule-override-title" className="section-title">
              Change {slot.kind === "workout" ? "workout" : "cardio"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close schedule override"
            className="icon-btn"
          >
            <svg aria-hidden="true" viewBox="0 0 10 10" fill="none" className="size-3">
              <path d="M1 9L9 1M1 1l8 8" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="flex flex-col gap-1">
          {relevantTypes.map((dt) => {
            const isSelected = currentTypeId === dt.id;
            const isPlanned = dt.id === slot.planned.id;
            return (
              <button
                key={dt.id}
                type="button"
                aria-pressed={isSelected}
                disabled={isPending}
                onClick={() => onSelect(dt.id)}
                className={`w-full text-left px-3.5 py-2.5 rounded-lg text-sm transition-colors flex items-center justify-between ${
                  isSelected
                    ? "bg-fill-strong text-white font-medium"
                    : "text-muted hover:bg-fill hover:text-soft"
                }`}
              >
                <span>{dt.name}</span>
                {isPlanned && !slot.isOverridden && (
                  <span className="text-xs text-faint">planned</span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            aria-pressed={isSkipSelected}
            disabled={isPending}
            onClick={() => onSelect(null)}
            className={`w-full text-left px-3.5 py-2.5 rounded-lg text-sm transition-colors ${
              isSkipSelected
                ? "bg-fill-strong text-muted font-medium"
                : "text-faint hover:bg-fill hover:text-muted"
            }`}
          >
            Skip this day
          </button>
        </div>

        {slot.isOverridden && (
          <div className="mt-3 pt-3 border-t border-line">
            <button
              type="button"
              disabled={isPending}
              onClick={onReset}
              className="w-full text-center text-xs text-faint hover:text-muted transition-colors py-1"
            >
              Reset to planned ({slot.planned.name})
            </button>
          </div>
        )}
        {error && <p className="mt-3 text-xs text-bad">{error}</p>}
      </div>
    </dialog>
  );
}

export function WeekChecklist({ items, dayTypes, todayKey }: Props) {
  const { refresh } = useRouter();
  const [modalSlot, setModalSlot] = useState<{ slot: ChecklistSlot; dayName: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (items.length === 0) {
    return (
      <div className="card flex flex-col gap-3 p-5">
        <div>
          <h2 className="section-title">Planned sessions</h2>
          <p className="mt-2 text-sm text-muted">No schedule set.</p>
        </div>
        <Link href="/settings" className="text-sm text-accent hover:opacity-80">
          Add schedule
        </Link>
      </div>
    );
  }

  // Sun-first display: (dayOfWeek+1)%7 maps Sun(6)→0, Mon(0)→1, …, Sat(5)→6
  const ordered = items.toSorted((a, b) => (a.dayOfWeek + 1) % 7 - (b.dayOfWeek + 1) % 7);

  function handleSelect(dayTypeId: string | null) {
    if (!modalSlot) return;
    const { slot } = modalSlot;

    // Selecting planned type when override exists = reset; selecting when no override = no-op
    if (dayTypeId === slot.planned.id) {
      if (slot.isOverridden) {
        startTransition(async () => {
          const result = await deleteOverride(slot.date, slot.kind);
          if (result.error) {
            setModalError("Could not reset this plan. Please try again.");
            return;
          }
          setModalError(null);
          setModalSlot(null);
          refresh();
        });
      } else {
        setModalError(null);
        setModalSlot(null);
      }
      return;
    }

    startTransition(async () => {
      const result = await upsertOverride(slot.date, slot.kind, dayTypeId);
      if (result.error) {
        setModalError("Could not save this override. Please try again.");
        return;
      }
      setModalError(null);
      setModalSlot(null);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.controller?.postMessage({
          type: "CLOSE_PLAN_NOTIFICATIONS",
          date: slot.date,
        });
      }
      refresh();
    });
  }

  function handleReset() {
    if (!modalSlot) return;
    const { slot } = modalSlot;
    startTransition(async () => {
      const result = await deleteOverride(slot.date, slot.kind);
      if (result.error) {
        setModalError("Could not reset this plan. Please try again.");
        return;
      }
      setModalError(null);
      setModalSlot(null);
      refresh();
    });
  }

  function openModal(slot: ChecklistSlot, dayName: string) {
    setModalError(null);
    setModalSlot({ slot, dayName });
  }

  return (
    <>
      <section className="card pb-2">
        <div className="px-5 pb-2 pt-5">
          <h2 className="section-title">Planned sessions</h2>
        </div>
        {ordered.map((day) => {
          const dayPassed = day.date <= todayKey;
          const isToday = day.date === todayKey;
          return (
            <div key={day.dayOfWeek} className={`flex items-center gap-3 px-5 py-1 ${isToday ? "bg-fill" : ""}`}>
              <span className={`w-10 shrink-0 text-sm ${isToday ? "font-semibold text-white" : "text-muted"}`}>
                {DAY_NAMES[day.dayOfWeek]}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {day.workout && (
                  <Pill
                    slot={day.workout}
                    dayPassed={dayPassed}
                    onClick={() => openModal(day.workout!, DAY_NAMES[day.dayOfWeek])}
                  />
                )}
                {day.cardio && (
                  <Pill
                    slot={day.cardio}
                    dayPassed={dayPassed}
                    onClick={() => openModal(day.cardio!, DAY_NAMES[day.dayOfWeek])}
                  />
                )}
              </div>
            </div>
          );
        })}
      </section>

      {modalSlot && (
        <OverrideModal
          slot={modalSlot.slot}
          dayName={modalSlot.dayName}
          dayTypes={dayTypes}
          isPending={isPending}
          error={modalError}
          onClose={() => setModalSlot(null)}
          onSelect={handleSelect}
          onReset={handleReset}
        />
      )}
    </>
  );
}
