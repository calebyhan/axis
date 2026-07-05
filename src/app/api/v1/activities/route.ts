import { NextResponse } from "next/server";
import { authenticate, paginationParams } from "../_lib/respond";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { auth, error } = await authenticate(request);
  if (error) return error;

  const url = new URL(request.url);
  const { limit, cursor } = paginationParams(url);
  const type = url.searchParams.get("type");
  const since = url.searchParams.get("since");
  const until = url.searchParams.get("until");

  let query = auth.supabase
    .from("activities")
    .select(
      "id, type, start_time, duration, source, distance, avg_heartrate, max_heartrate, calories, elevation_gain, avg_pace, notes"
    )
    .eq("user_id", auth.userId)
    .order("start_time", { ascending: false })
    .limit(limit);

  if (type) query = query.eq("type", type);
  if (since) query = query.gte("start_time", since);
  if (until) query = query.lte("start_time", until);
  if (cursor) query = query.lt("start_time", cursor);

  const { data, error: dbError } = await query;
  if (dbError) return NextResponse.json({ error: dbError.message }, { status: 500 });

  const nextCursor = data && data.length === limit ? data[data.length - 1].start_time : null;
  return NextResponse.json({ data, meta: { next_cursor: nextCursor } });
}
