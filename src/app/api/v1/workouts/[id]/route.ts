import { NextResponse } from "next/server";
import { authenticate } from "../../_lib/respond";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { auth, error } = await authenticate(request);
  if (error) return error;

  const { id } = await params;

  const { data, error: dbError } = await auth.supabase
    .from("activities")
    .select(
      "id, start_time, duration, notes, session_sets(set_number, reps, weight, rpe, feel, exercises(name))"
    )
    .eq("user_id", auth.userId)
    .eq("type", "workout")
    .eq("id", id)
    .maybeSingle();

  if (dbError) return NextResponse.json({ error: dbError.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({ data });
}
