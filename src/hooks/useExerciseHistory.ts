"use client";

import { useEffect, useState } from "react";
import { EXERCISE_SESSION_SELECT, toExerciseSessions, type ExerciseSession, type ExerciseSessionQueryRow } from "@/lib/exercise-history";
import { createClient } from "@/lib/supabase/client";

const HISTORY_TIMEOUT_MS = 5000;
/** About two years of training a lift weekly. The exercise page has the rest. */
const SESSION_LIMIT = 100;
const NO_SESSIONS: ExerciseSession[] = [];

/** Past sessions of an exercise, newest first. Empty when they can't be loaded. */
export function useExerciseHistory(exerciseId: string | null): { sessions: ExerciseSession[]; loading: boolean } {
  const [loaded, setLoaded] = useState<{ exerciseId: string; sessions: ExerciseSession[] } | null>(null);

  useEffect(() => {
    if (!exerciseId) return;
    let cancelled = false;
    const supabase = createClient();
    // History is optional, so give up quickly instead of sitting through the client's own retries.
    const signal = navigator.onLine ? AbortSignal.timeout(HISTORY_TIMEOUT_MS) : AbortSignal.abort();
    supabase
      .from("activities")
      .select(EXERCISE_SESSION_SELECT)
      .eq("type", "workout")
      .eq("session_sets.exercise_id", exerciseId)
      .order("start_time", { ascending: false })
      .limit(SESSION_LIMIT)
      .abortSignal(signal)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) console.error("[useExerciseHistory] Failed to load sets", error.message);
        setLoaded({ exerciseId, sessions: toExerciseSessions((data ?? []) as ExerciseSessionQueryRow[]) });
      });
    return () => {
      cancelled = true;
    };
  }, [exerciseId]);

  if (!exerciseId) return { sessions: NO_SESSIONS, loading: false };
  if (loaded?.exerciseId !== exerciseId) return { sessions: NO_SESSIONS, loading: true };
  return { sessions: loaded.sessions, loading: false };
}
