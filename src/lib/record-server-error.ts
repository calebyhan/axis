import { createClient } from "@supabase/supabase-js";
import { crashReportArgs, describeCrash } from "@/lib/crash-reports";
import { getSupabasePublishableKey, getSupabaseUrl } from "@/lib/env";
import { accessTokenFromCookies } from "@/lib/supabase/access-token-cookie";

interface FailedRequest {
  path: string;
  headers: NodeJS.Dict<string | string[]>;
}

const TIMEOUT_MS = 3000;

export async function recordServerError(error: unknown, { path, headers }: FailedRequest): Promise<void> {
  try {
    // Errors belong to a user, so failures on public routes only go to the server log.
    const token = accessTokenFromCookies([headers.cookie ?? ""].flat().join("; "));
    if (!token) return;

    const supabase = createClient(getSupabaseUrl(), getSupabasePublishableKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const report = describeCrash(error, { path, userAgent: String(headers["user-agent"] ?? "") });
    const { error: failure } = await supabase
      .rpc("record_app_error", crashReportArgs(report, "server"))
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    if (failure) console.error("[crash-report] could not save a server error", failure.message);
  } catch (failure) {
    console.error("[crash-report] could not save a server error", failure);
  }
}
