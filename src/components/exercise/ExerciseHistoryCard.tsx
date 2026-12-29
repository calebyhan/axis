"use client";

import { useState } from "react";
import { ExerciseSessionList } from "@/components/exercise/ExerciseSessionList";
import type { ExerciseSession } from "@/lib/exercise-history";
import type { Units } from "@/types";

const PREVIEW_SESSIONS = 10;

export function ExerciseHistoryCard({ sessions, units, timeZone }: { sessions: ExerciseSession[]; units: Units; timeZone: string }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="card p-5">
      <h2 className="section-title mb-4">Sessions</h2>
      <ExerciseSessionList sessions={sessions} count={expanded ? sessions.length : PREVIEW_SESSIONS} units={units} timeZone={timeZone} linkToWorkout />
      {sessions.length > PREVIEW_SESSIONS && !expanded && (
        <button type="button" onClick={() => setExpanded(true)} className="btn mt-4 w-full">
          Show all {sessions.length}
        </button>
      )}
    </section>
  );
}
