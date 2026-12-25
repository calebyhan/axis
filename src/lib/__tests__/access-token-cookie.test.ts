import { createServerClient } from "@supabase/ssr";
import { expect, it } from "vitest";
import { accessTokenFromCookies } from "@/lib/supabase/access-token-cookie";

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** The cookies exactly as the installed Supabase library writes them. */
async function cookiesFor(padding: string) {
  const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: "user-1", exp: 4_000_000_000 })}.c2ln`;
  const written: { name: string; value: string }[] = [];
  const user = { id: "user-1", padding };
  const client = createServerClient("http://localhost:1", "key", {
    cookies: { getAll: () => [], setAll: (cookies: { name: string; value: string }[]) => { written.push(...cookies); } },
    global: { fetch: async () => new Response(JSON.stringify(user), { headers: { "content-type": "application/json" } }) },
  });
  await client.auth.setSession({ access_token: token, refresh_token: "refresh" });
  return { token, header: ["other=1", ...written.filter(({ value }) => value).map(({ name, value }) => `${name}=${value}`)].join("; "), count: written.length };
}

it("reads the access token from the sign-in cookies, split or not", async () => {
  for (const padding of ["", "é".repeat(6000)]) {
    const { token, header, count } = await cookiesFor(padding);
    expect(count).toBeGreaterThan(padding ? 1 : 0);
    expect(accessTokenFromCookies(header)).toBe(token);
  }
});

it("returns null when signed out or unreadable", () => {
  for (const header of ["", "other=1", "sb-x-auth-token=base64-%%%", "sb-x-auth-token=base64-e30"]) {
    expect(accessTokenFromCookies(header)).toBeNull();
  }
});
