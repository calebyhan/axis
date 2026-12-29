import { EXERCISE_FEELS, FEEL_LABELS, type ExerciseFeel } from "@/lib/exercise-feel";

interface Props {
  exerciseName: string;
  value: ExerciseFeel | null;
  onChange: (feel: ExerciseFeel | null) => void;
}

/** One optional question per exercise. Tapping the answer again takes it back. */
export function FeelPicker({ exerciseName, value, onChange }: Props) {
  return (
    <div>
      <div className="mb-1.5 text-[0.8125rem] text-muted">How did it feel? (optional)</div>
      <div className="flex gap-2" role="group" aria-label={`How ${exerciseName} felt`}>
        {EXERCISE_FEELS.map((feel) => (
          <button
            key={feel}
            type="button"
            aria-pressed={value === feel}
            onClick={() => onChange(value === feel ? null : feel)}
            className={`min-h-11 flex-1 rounded-xl text-[0.9375rem] font-medium transition-colors ${
              value === feel ? "bg-accent text-[var(--on-accent)]" : "bg-fill text-soft hover:bg-fill-strong"
            }`}
          >
            {FEEL_LABELS[feel]}
          </button>
        ))}
      </div>
    </div>
  );
}
