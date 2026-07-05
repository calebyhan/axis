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
      "id, type, start_time, duration, source, distance, avg_heartrate, max_heartrate, calories, elevation_gain, avg_pace, notes, description"
    )
    .eq("user_id", auth.userId)
    .eq("id", id)
    .maybeSingle();

  if (dbError) return NextResponse.json({ error: dbError.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({ data });
}
