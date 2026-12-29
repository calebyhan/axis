import { localDateStr } from "@/lib/planner";

interface Props {
  idPrefix: string;
  date: string;
  time: string;
  onChange: (value: { date: string; time: string }) => void;
}

// Safari gives date inputs a minimum width of their own, which overflows a phone.
const INPUT_CLASS = "field min-w-0 max-w-full appearance-none [-webkit-appearance:none]";

/** When something started, today at the latest. */
export function DateTimeFields({ idPrefix, date, time, onChange }: Props) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="min-w-0">
        <label htmlFor={`${idPrefix}-date`} className="block mb-1.5 text-[0.8125rem] text-muted">Date</label>
        <input
          id={`${idPrefix}-date`}
          type="date"
          max={localDateStr(new Date())}
          value={date}
          onChange={(event) => onChange({ date: event.target.value, time })}
          className={INPUT_CLASS}
          required
        />
      </div>
      <div className="min-w-0">
        <label htmlFor={`${idPrefix}-time`} className="block mb-1.5 text-[0.8125rem] text-muted">Start time</label>
        <input
          id={`${idPrefix}-time`}
          type="time"
          value={time}
          onChange={(event) => onChange({ date, time: event.target.value })}
          className={INPUT_CLASS}
          required
        />
      </div>
    </div>
  );
}
