import { createAdminClient } from "@/lib/supabase/server";
import { hashAccessToken } from "@/lib/api-tokens/generate";

const RATE_LIMIT_WINDOW_SECONDS = 60;
const RATE_LIMIT_MAX_REQUESTS = 60;

export interface TokenAuthResult {
  supabase: ReturnType<typeof createAdminClient>;
  userId: string;
}
export type TokenAuthError = { status: 401 | 429; error: string };

export async function getUserFromToken(
  request: Request
): Promise<TokenAuthResult | TokenAuthError> {
  const match = (request.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/);
  if (!match || !match[1].startsWith("axis_pat_")) {
    return { status: 401, error: "Missing or invalid bearer token" };
  }

  const supabase = createAdminClient();
  const { data: token } = await supabase
    .from("access_tokens")
    .select("id, user_id")
    .eq("token_hash", hashAccessToken(match[1].trim()))
    .is("revoked_at", null)
    .maybeSingle();

  if (!token) return { status: 401, error: "Invalid or revoked token" };

  const { data: allowed } = await supabase.rpc("bump_token_rate_limit", {
    p_token_id: token.id,
    p_window_seconds: RATE_LIMIT_WINDOW_SECONDS,
    p_max_requests: RATE_LIMIT_MAX_REQUESTS,
  });
  if (!allowed) return { status: 429, error: "Rate limit exceeded, try again shortly" };

  await supabase
    .from("access_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", token.id);

  return { supabase, userId: token.user_id };
}

export function isTokenAuthError(
  result: TokenAuthResult | TokenAuthError
): result is TokenAuthError {
  return "error" in result;
}
