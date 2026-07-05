import { NextResponse } from "next/server";
import { getUserFromToken, isTokenAuthError } from "@/lib/api-tokens/auth";

export async function authenticate(request: Request) {
  const result = await getUserFromToken(request);
  if (isTokenAuthError(result)) {
    return { error: NextResponse.json({ error: result.error }, { status: result.status }) } as const;
  }
  return { auth: result } as const;
}

export function paginationParams(url: URL) {
  const limit = Math.min(Number(url.searchParams.get("limit")) || 50, 200);
  return { limit, cursor: url.searchParams.get("cursor") };
}
