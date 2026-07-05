import { NextResponse } from "next/server";
import { authenticate } from "../../_lib/respond";
import { getWeeklyStats } from "@/lib/api-tokens/weekly-stats";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { auth, error } = await authenticate(request);
  if (error) return error;

  const url = new URL(request.url);
  const weeks = Math.min(Number(url.searchParams.get("weeks")) || 1, 52);

  try {
    const data = await getWeeklyStats(auth.supabase, auth.userId, weeks);
    return NextResponse.json({ data });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
