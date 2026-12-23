"use client";

import { useId, useState } from "react";
import { computeE1RM } from "@/lib/e1rm";
import { displayWeightToKg, kgToDisplayWeight, roundDisplayWeight, weightUnit } from "@/lib/units";
import type { SessionSet, Units } from "@/types";

interface Props {
  exerciseName: string;
  sets: SessionSet[];
  suggestedSet: SessionSet | null;
  weightIncrement: number; // active display unit
  units: Units;
  onAddSet: (set: { reps: number; weight: number; rpe: number }) => void; // weight always kg
  onUpdateSet?: (setIndex: number, set: SessionSet) => void;
  onDeleteSet?: (setIndex: number) => void;
}

function inputNumber(value: number) {
  return String(roundDisplayWeight(value));
}

function LoggedSetRow({
  set,
  setIdx,
  weightIncrement,
  units,
  onUpdateSet,
  onDeleteSet,
}: {
  set: SessionSet;
  setIdx: number;
  weightIncrement: number;
  units: Units;
  onUpdateSet?: (setIndex: number, set: SessionSet) => void;
  onDeleteSet?: (setIndex: number) => void;
}) {
  const rowId = useId();
  const unit = weightUnit(units);
  const [editing, setEditing] = useState(false);
  const [repsStr, setRepsStr] = useState(String(set.reps));
  const [weightStr, setWeightStr] = useState(() => inputNumber(kgToDisplayWeight(set.weight, units)));
  const [rpeStr, setRpeStr] = useState(String(set.rpe));

  const reps = Math.max(1, parseInt(repsStr) || 1);
  const weightDisplay = Math.max(0, parseFloat(weightStr) || 0);
  const rpe = Math.min(10, Math.max(1, parseFloat(rpeStr) || 1));
  const canEdit = !!onUpdateSet;
  const canDelete = !!onDeleteSet;

  function displayToKg(value: number) {
    return displayWeightToKg(value, units);
  }

  function resetDraft() {
    setRepsStr(String(set.reps));
    setWeightStr(inputNumber(kgToDisplayWeight(set.weight, units)));
    setRpeStr(String(set.rpe));
  }

  function handleSave() {
    onUpdateSet?.(setIdx, { reps, weight: displayToKg(weightDisplay), rpe });
    setEditing(false);
  }

  if (editing) {
    return (
      <div className="rounded-xl bg-fill p-3">
        <div className="mb-3 flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-white">Set {setIdx + 1}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                resetDraft();
                setEditing(false);
              }}
              className="text-xs text-muted hover:text-white"
            >
              Cancel
            </button>
            {canDelete && (
              <button
                type="button"
                onClick={() => onDeleteSet?.(setIdx)}
                className="text-xs text-bad hover:text-bad"
              >
                Delete
              </button>
            )}
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={`${rowId}-weight`} className="text-xs text-muted">Weight ({unit})</label>
            <input
              id={`${rowId}-weight`}
              aria-label={`Weight in ${unit}`}
              type="number"
              inputMode="decimal"
              step={weightIncrement}
              value={weightStr}
              onChange={(e) => setWeightStr(e.target.value)}
              onBlur={() => setWeightStr(String(Math.max(0, roundDisplayWeight(parseFloat(weightStr) || 0))))}
              className="field min-w-0 text-center"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${rowId}-reps`} className="text-xs text-muted">Reps</label>
            <input
              id={`${rowId}-reps`}
              aria-label="Reps"
              type="number"
              inputMode="numeric"
              value={repsStr}
              onChange={(e) => setRepsStr(e.target.value)}
              onBlur={() => setRepsStr(String(Math.max(1, parseInt(repsStr) || 1)))}
              className="field min-w-0 text-center"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${rowId}-rpe`} className="text-xs text-muted">RPE</label>
            <input
              id={`${rowId}-rpe`}
              aria-label="RPE"
              type="number"
              inputMode="decimal"
              step="0.5"
              value={rpeStr}
              onChange={(e) => setRpeStr(e.target.value)}
              onBlur={() => setRpeStr(String(Math.min(10, Math.max(1, parseFloat(rpeStr) || 1))))}
              className="field min-w-0 text-center"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={handleSave}
          className="btn btn-primary mt-3 w-full"
        >
          Save set
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3 py-1 text-[0.9375rem]">
      <span className="text-muted">Set {setIdx + 1}</span>
      <span className="min-w-0 truncate tabular-nums">
        {inputNumber(kgToDisplayWeight(set.weight, units))} {unit} × {set.reps} @ RPE {set.rpe}
      </span>
      <div className="flex items-center gap-2">
        <span className="hidden text-[0.8125rem] text-muted sm:inline">
          {inputNumber(kgToDisplayWeight(computeE1RM(set.weight, set.reps), units))} e1RM
        </span>
        {canEdit && (
          <button
            type="button"
            onClick={() => {
              resetDraft();
              setEditing(true);
            }}
            aria-label={`Edit set ${setIdx + 1}`}
            className="icon-btn"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="size-3.5">
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}

export function SetLogger({ exerciseName, sets, suggestedSet, weightIncrement, units, onAddSet, onUpdateSet, onDeleteSet }: Props) {
  const lastSet = sets[sets.length - 1];
  const seedSet = suggestedSet ?? lastSet;
  const unit = weightUnit(units);

  function kgToDisplay(kg: number) {
    return roundDisplayWeight(kgToDisplayWeight(kg, units));
  }
  function displayToKg(v: number) {
    return displayWeightToKg(v, units);
  }

  const [repsStr, setRepsStr] = useState(String(seedSet?.reps ?? 8));
  const [weightStr, setWeightStr] = useState(String(kgToDisplay(seedSet?.weight ?? 0)));
  const [rpeStr, setRpeStr] = useState(String(seedSet?.rpe ?? 7));

  const reps = Math.max(1, parseInt(repsStr) || 1);
  const weightDisplay = parseFloat(weightStr) || 0;
  const rpe = Math.min(10, Math.max(1, parseFloat(rpeStr) || 1));

  const e1rmDisplay = kgToDisplay(computeE1RM(displayToKg(weightDisplay), reps));

  function handleAdd() {
    onAddSet({ reps, weight: displayToKg(weightDisplay), rpe });
  }

  return (
    <div className="flex flex-col gap-4">
      <h3 className="section-title">{exerciseName}</h3>

      {sets.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {sets.map((s, setIdx) => (
            <LoggedSetRow
              key={`set-${setIdx}-${s.weight}-${s.reps}`}
              set={s}
              setIdx={setIdx}
              weightIncrement={weightIncrement}
              units={units}
              onUpdateSet={onUpdateSet}
              onDeleteSet={onDeleteSet}
            />
          ))}
        </div>
      )}

      <div className="flex flex-col divide-y divide-line">
        <Stepper
          id="set-weight-input"
          label={`Weight (${unit})`}
          name="weight"
          value={weightStr}
          step={weightIncrement}
          inputMode="decimal"
          onChange={setWeightStr}
          onCommit={() => setWeightStr(String(Math.max(0, roundDisplayWeight(parseFloat(weightStr) || 0))))}
          onDecrease={() => setWeightStr(String(Math.max(0, roundDisplayWeight(weightDisplay - weightIncrement))))}
          onIncrease={() => setWeightStr(String(roundDisplayWeight(weightDisplay + weightIncrement)))}
        />
        <Stepper
          id="set-reps-input"
          label="Reps"
          name="reps"
          value={repsStr}
          inputMode="numeric"
          onChange={setRepsStr}
          onCommit={() => setRepsStr(String(Math.max(1, parseInt(repsStr) || 1)))}
          onDecrease={() => setRepsStr(String(Math.max(1, reps - 1)))}
          onIncrease={() => setRepsStr(String(reps + 1))}
        />
        <Stepper
          id="set-rpe-input"
          label="RPE"
          name="RPE"
          value={rpeStr}
          step={0.5}
          inputMode="decimal"
          onChange={setRpeStr}
          onCommit={() => setRpeStr(String(Math.min(10, Math.max(1, parseFloat(rpeStr) || 1))))}
          onDecrease={() => setRpeStr(String(Math.max(1, Math.round((rpe - 0.5) * 10) / 10)))}
          onIncrease={() => setRpeStr(String(Math.min(10, Math.round((rpe + 0.5) * 10) / 10)))}
        />
      </div>

      <button
        type="button"
        onClick={handleAdd}
        className="btn btn-primary w-full"
      >
        Log set {sets.length + 1}
      </button>

      <p className="text-center text-[0.8125rem] text-muted">
        Estimated 1RM <span className="font-medium text-white">{e1rmDisplay.toFixed(1)} {unit}</span>
      </p>
    </div>
  );
}

function Stepper({ id, label, name, value, step, inputMode, onChange, onCommit, onDecrease, onIncrease }: {
  id: string;
  label: string;
  name: string;
  value: string;
  step?: number;
  inputMode: "decimal" | "numeric";
  onChange: (value: string) => void;
  onCommit: () => void;
  onDecrease: () => void;
  onIncrease: () => void;
}) {
  const buttonClass = "flex size-12 shrink-0 items-center justify-center rounded-xl bg-fill text-white transition-colors hover:bg-fill-strong active:bg-fill-strong";
  return (
    <div className="flex items-center gap-2 py-2">
      <label htmlFor={id} className="flex-1 text-[0.9375rem] text-soft">{label}</label>
      <button type="button" aria-label={`Decrease ${name}`} onClick={onDecrease} className={buttonClass}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="size-5"><path d="M5 12h14" /></svg>
      </button>
      <input
        id={id}
        type="number"
        inputMode={inputMode}
        step={step}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onCommit}
        className="figure h-12 w-24 rounded-xl bg-transparent text-center text-[2rem] text-white focus:bg-fill focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <button type="button" aria-label={`Increase ${name}`} onClick={onIncrease} className={buttonClass}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="size-5"><path d="M12 5v14M5 12h14" /></svg>
      </button>
    </div>
  );
}
