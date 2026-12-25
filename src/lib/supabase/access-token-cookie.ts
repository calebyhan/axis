import { parseCookieHeader, stringFromBase64URL } from "@supabase/ssr";

const SESSION_COOKIE = /^(sb-.+-auth-token)(?:\.(\d+))?$/;
const BASE64_PREFIX = "base64-";

/**
 * The access token in a Cookie header, for code that runs outside a page or route. Unlike a Supabase
 * client, this never refreshes the session: the new cookies could not be sent back, which would sign
 * the user out.
 */
export function accessTokenFromCookies(header: string): string | null {
  const parts = parseCookieHeader(header)
    .flatMap(({ name, value }) => {
      const match = SESSION_COOKIE.exec(name);
      return match && value ? [{ index: Number(match[2] ?? 0), value }] : [];
    })
    .sort((a, b) => a.index - b.index);

  try {
    const joined = parts.map(({ value }) => value).join("");
    const json = joined.startsWith(BASE64_PREFIX) ? stringFromBase64URL(joined.slice(BASE64_PREFIX.length)) : joined;
    const token = (JSON.parse(json) as { access_token?: unknown }).access_token;
    return typeof token === "string" ? token : null;
  } catch {
    return null;
  }
}
