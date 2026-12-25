import { NextResponse } from "next/server";
import { z } from "zod";
import { crashReportArgs } from "@/lib/crash-reports";
import { getSession } from "@/lib/supabase/server";

const crashReport = z.object({
  id: z.uuid(),
  occurred_at: z.iso.datetime(),
  name: z.string().max(100),
  message: z.string().max(1000),
  stack: z.string().max(4000).nullable(),
  digest: z.string().max(100).nullable(),
  path: z.string().max(200),
  app_version: z.string().max(40),
  user_agent: z.string().max(400),
});

export async function POST(request: Request) {
  const { supabase, user } = await getSession();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const report = crashReport.safeParse(await request.json().catch(() => null));
  if (!report.success) return NextResponse.json({ error: "Invalid crash report" }, { status: 400 });

  const { error } = await supabase.rpc("record_app_error", crashReportArgs(report.data, "browser"));
  if (error) {
    console.error("[api] crash report failed", error.message);
    return NextResponse.json({ error: "Could not save the crash report." }, { status: 503 });
  }
  return new Response(null, { status: 204 });
}
