"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { selectLastSameTypeSession, type LastSessionSetRow, type LastSessionSummary } from "@/lib/last-session";
import type { DayType } from "@/types";

/** How far back to look for a session carrying the target day type. */
const CANDIDATE_ACTIVITY_LIMIT = 30;
/**
 * How many recent sessions to pull sets for when no candidate carries the day
 * type. The muscle-focus fallback needs each session's worked muscles, so this
 * is deliberately tighter than the candidate scan above.
 */
const FALLBACK_ACTIVITY_LIMIT = 12;

const SET_SELECT = `
  set_number, reps, weight, rpe, feel, created_at, exercise_id,
  activities!inner(id, start_time, day_type_id),
  exercises!inner(name, primary_muscles)
`;

interface LastSameTypeSessionState {
  summary: LastSessionSummary | null;
  loading: boolean;
}

interface LoadedSummary {
  key: string;
  summary: LastSessionSummary | null;
}

function stateKey(dayType: DayType | null): string {
  return `${dayType?.id ?? ""}|${(dayType?.muscle_focus ?? []).join(",")}`;
}

/**
 * Loads a summary of the most recent saved workout of the same type as
 * `dayType`. Returns `null` when there is nothing comparable to show — including
 * when the read fails, so an offline session gets a clean empty state instead of
 * a spinner that never resolves.
 *
 * Pass `undefined` while the caller is still resolving today's day type.
 */
export function useLastSameTypeSession(dayType: DayType | null | undefined): LastSameTypeSessionState {
  const [loaded, setLoaded] = useState<LoadedSummary | null>(null);

  const dayTypeId = dayType?.id ?? null;
  const muscleFocus = dayType?.muscle_focus ?? null;
  // Nothing to match on: no day type and no focus muscles. Decidable without a read.
  const hasMatchTarget = Boolean(dayTypeId) || (muscleFocus?.length ?? 0) > 0;
  const key = dayType === undefined || !hasMatchTarget ? null : stateKey(dayType);

  useEffect(() => {
    if (key === null) return;

    let cancelled = false;
    const supabase = createClient();

    async function load(): Promise<LastSessionSummary | null> {
      const { data: activities, error: activitiesError } = await supabase
        .from("activities")
        .select("id, day_type_id")
        .eq("type", "workout")
        .order("start_time", { ascending: false })
        .limit(CANDIDATE_ACTIVITY_LIMIT);

      if (activitiesError) throw new Error(activitiesError.message);
      if (!activities || activities.length === 0) return null;

      // A day type match is decidable from the activity rows alone, so in the
      // common case we only need sets for that one session.
      const strictMatch = dayTypeId
        ? activities.find((activity) => activity.day_type_id === dayTypeId)
        : undefined;
      const activityIds = strictMatch
        ? [strictMatch.id]
        : activities.slice(0, FALLBACK_ACTIVITY_LIMIT).map((activity) => activity.id);

      const { data: rows, error: rowsError } = await supabase
        .from("session_sets")
        .select(SET_SELECT)
        .in("activity_id", activityIds);

      if (rowsError) throw new Error(rowsError.message);

      return selectLastSameTypeSession((rows ?? []) as unknown as LastSessionSetRow[], {
        dayTypeId,
        muscleFocus,
      });
    }

    load()
      .then((summary) => {
        if (!cancelled) setLoaded({ key, summary });
      })
      .catch((error: unknown) => {
        console.error("[useLastSameTypeSession] Failed to load previous session", error);
        if (!cancelled) setLoaded({ key, summary: null });
      });

    return () => {
      cancelled = true;
    };
    // muscleFocus is a fresh array each render; `key` captures its contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!hasMatchTarget) return { summary: null, loading: false };
  if (key === null || loaded?.key !== key) return { summary: null, loading: true };
  return { summary: loaded.summary, loading: false };
}
