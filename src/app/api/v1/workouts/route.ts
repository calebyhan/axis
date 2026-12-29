import { NextResponse } from "next/server";
import { authenticate, paginationParams } from "../_lib/respond";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { auth, error } = await authenticate(request);
  if (error) return error;

  const url = new URL(request.url);
  const { limit, cursor } = paginationParams(url);
  const since = url.searchParams.get("since");
  const until = url.searchParams.get("until");

  let query = auth.supabase
    .from("activities")
    .select(
      "id, start_time, duration, notes, session_sets(set_number, reps, weight, rpe, feel, exercises(name))"
    )
    .eq("user_id", auth.userId)
    .eq("type", "workout")
    .order("start_time", { ascending: false })
    .limit(limit);

  if (since) query = query.gte("start_time", since);
  if (until) query = query.lte("start_time", until);
  if (cursor) query = query.lt("start_time", cursor);

  const { data, error: dbError } = await query;
  if (dbError) return NextResponse.json({ error: dbError.message }, { status: 500 });

  const nextCursor = data && data.length === limit ? data[data.length - 1].start_time : null;
  return NextResponse.json({ data, meta: { next_cursor: nextCursor } });
}
