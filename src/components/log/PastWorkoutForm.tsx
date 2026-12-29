"use client";

import { useState } from "react";
import { DateTimeFields } from "@/components/ui/DateTimeFields";
import { DurationFields, durationSeconds } from "@/components/ui/DurationFields";
import { localTimeStr, parseLocalDateTime } from "@/lib/dates";
import { localDateStr } from "@/lib/planner";

/** Asks when a forgotten workout happened. Its exercises are entered in the workout screen after this. */
export function PastWorkoutForm({ onStart }: { onStart: (startTime: Date, durationSeconds: number) => void }) {
  const [start, setStart] = useState(() => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    return { date: localDateStr(yesterday), time: localTimeStr(yesterday) };
  });
  const [duration, setDuration] = useState({ hours: "1", minutes: "0" });
  const [error, setError] = useState("");

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const now = new Date();
    const startTime = parseLocalDateTime(start.date, start.time);
    if (!startTime) return setError("Enter a valid date and time.");
    // Workouts are told apart by start time, and saving a second one at the same moment would replace
    // the first. Inputs stop at minutes, so the rest comes from the clock.
    startTime.setSeconds(now.getSeconds(), now.getMilliseconds());
    if (startTime > now) return setError("A workout can't start in the future.");
    const seconds = durationSeconds(duration);
    if (seconds <= 0) return setError("Enter how long it took.");
    onStart(startTime, seconds);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <DateTimeFields idPrefix="past-workout" {...start} onChange={setStart} />
      <DurationFields idPrefix="past-workout" {...duration} onChange={setDuration} />
      {error && <p role="alert" className="text-bad text-xs">{error}</p>}
      <button type="submit" className="btn btn-primary w-full">Add exercises</button>
    </form>
  );
}
