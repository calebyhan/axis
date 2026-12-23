import { NextResponse, after } from "next/server";
import { revalidatePath } from "next/cache";
import { autoGenerateWorkoutSummary } from "@/lib/ai/auto-generate";
import { rememberTimeZone } from "@/lib/remember-time-zone";
import { getSession } from "@/lib/supabase/server";
import { workoutPayloadError, type SaveWorkoutPayload } from "@/lib/workout-payload";

export const runtime = "nodejs";

/** Data errors, broken constraints and exceptions raised by the save function. Retrying cannot help. */
function isRefusedByDatabase(code: string | undefined): boolean {
  return /^(22|23|P0)/.test(code ?? "");
}

// A route rather than a server action: the client needs to time out a weak connection, and a workout
// queued offline must still be accepted after a deploy, when server action ids have changed.
export async function POST(request: Request) {
  const { supabase, user } = await getSession();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as (SaveWorkoutPayload & { user_id?: string }) | null;
  const invalid = workoutPayloadError(body);
  if (!body || invalid) return NextResponse.json({ error: invalid }, { status: 400 });
  if (body.user_id !== user.id) {
    return NextResponse.json({ error: "This workout belongs to another account." }, { status: 403 });
  }

  await rememberTimeZone(supabase, user.id, body.timezone);

  const { data, error } = await supabase.rpc("save_workout_session", {
    p_start_time: new Date(body.start_time).toISOString(),
    p_duration: Math.floor(body.duration),
    p_day_type_id: body.day_type_id ?? null,
    p_sets: body.sets.map(({ exercise_id, set_number, reps, weight, rpe }) => ({ exercise_id, set_number, reps, weight, rpe })),
  });

  if (error) {
    console.error("[api] workout save failed", error.code, error.message);
    return isRefusedByDatabase(error.code)
      ? NextResponse.json({ error: "The server could not accept this workout." }, { status: 400 })
      : NextResponse.json({ error: "Could not save the workout right now." }, { status: 503 });
  }

  revalidatePath("/dashboard");
  revalidatePath("/activity");
  revalidatePath("/stats");

  const activityId = data as string;
  after(() => autoGenerateWorkoutSummary(supabase, user.id, activityId));

  return NextResponse.json({ activityId });
}
