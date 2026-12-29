interface Props {
  idPrefix: string;
  hours: string;
  minutes: string;
  onChange: (value: { hours: string; minutes: string }) => void;
}

export function durationSeconds({ hours, minutes }: { hours: string; minutes: string }): number {
  return (parseInt(hours) || 0) * 3600 + (parseInt(minutes) || 0) * 60;
}

export function DurationFields({ idPrefix, hours, minutes, onChange }: Props) {
  return (
    <div>
      <div className="block mb-1.5 text-[0.8125rem] text-muted">Duration</div>
      <div className="flex gap-2">
        <label htmlFor={`${idPrefix}-hours`} className="sr-only">Hours</label>
        <input
          type="number"
          inputMode="numeric"
          min="0"
          id={`${idPrefix}-hours`}
          value={hours}
          onChange={(event) => onChange({ hours: event.target.value, minutes })}
          placeholder="0"
          className="field flex-1 text-center"
        />
        <span className="text-muted self-center">h</span>
        <label htmlFor={`${idPrefix}-minutes`} className="sr-only">Minutes</label>
        <input
          type="number"
          inputMode="numeric"
          min="0"
          max="59"
          id={`${idPrefix}-minutes`}
          value={minutes}
          onChange={(event) => onChange({ hours, minutes: event.target.value })}
          placeholder="30"
          className="field flex-1 text-center"
        />
        <span className="text-muted self-center">m</span>
      </div>
    </div>
  );
}
