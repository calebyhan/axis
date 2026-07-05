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
    .from("daily_checkins")
    .select("id, date, body_weight, notes")
    .eq("user_id", auth.userId)
    .order("date", { ascending: false })
    .limit(limit);

  if (since) query = query.gte("date", since);
  if (until) query = query.lte("date", until);
  if (cursor) query = query.lt("date", cursor);

  const { data, error: dbError } = await query;
  if (dbError) return NextResponse.json({ error: dbError.message }, { status: 500 });

  const nextCursor = data && data.length === limit ? data[data.length - 1].date : null;
  return NextResponse.json({ data, meta: { next_cursor: nextCursor } });
}
