"use client";

interface Props<T extends string> {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
}

/** Picks exactly one of a few short options. */
export function Segmented<T extends string>({ options, value, onChange, ariaLabel, disabled, className = "" }: Props<T>) {
  return (
    <div className={`flex gap-0.5 rounded-xl bg-fill p-1 ${className}`} role="group" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          className={`min-h-9 min-w-0 flex-auto rounded-[0.5rem] px-3 text-sm font-medium transition-colors disabled:opacity-45 ${
            value === option.value ? "bg-fill-strong text-white" : "text-muted hover:text-white"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
