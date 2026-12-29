import { EXERCISE_SESSION_SELECT, toExerciseSessions, type ExerciseSession, type ExerciseSessionQueryRow } from "@/lib/exercise-history";
import { getAuthUser } from "@/lib/queries/profile";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { createClient } from "@/lib/supabase/server";
import type { Exercise } from "@/types";

/** An exercise with every session it was ever logged in, newest first. Null when there is no such exercise. */
export async function getExerciseHistory(exerciseId: string): Promise<{ exercise: Exercise; sessions: ExerciseSession[] } | null> {
  const [supabase, user] = await Promise.all([createClient(), getAuthUser()]);
  if (!user) return null;

  const [exerciseRes, sessionsRes] = await Promise.all([
    supabase.from("exercises").select("*").eq("id", exerciseId).maybeSingle(),
    fetchAllRows(() =>
      supabase
        .from("activities")
        .select(EXERCISE_SESSION_SELECT)
        .eq("user_id", user.id)
        .eq("type", "workout")
        .eq("session_sets.exercise_id", exerciseId)
        .order("start_time", { ascending: false })
        .order("id")
    ),
  ]);

  if (exerciseRes.error) console.error("[query] getExerciseHistory exercise failed", exerciseRes.error.message);
  if (!exerciseRes.data) return null;
  // An empty page would claim the exercise was never done.
  if (sessionsRes.error) throw new Error(`Could not load exercise history: ${sessionsRes.error.message}`);

  return { exercise: exerciseRes.data as Exercise, sessions: toExerciseSessions((sessionsRes.data ?? []) as ExerciseSessionQueryRow[]) };
}
