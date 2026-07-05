import { randomBytes, createHash } from "crypto";

const TOKEN_PREFIX = "axis_pat_";

export interface GeneratedToken {
  raw: string; // shown once, never persisted
  prefix: string; // e.g. "axis_pat_9f3a2b1c" — safe to store/display
  hash: string; // sha256 hex — what's persisted
}

export function generateAccessToken(): GeneratedToken {
  const secret = randomBytes(24).toString("base64url");
  const raw = `${TOKEN_PREFIX}${secret}`;
  return { raw, prefix: raw.slice(0, TOKEN_PREFIX.length + 8), hash: hashAccessToken(raw) };
}

export function hashAccessToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}
