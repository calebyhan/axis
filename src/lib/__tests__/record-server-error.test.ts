import { afterEach, beforeEach, expect, it, vi } from "vitest";

const supabase = vi.hoisted(() => ({ createClient: vi.fn(), rpc: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: supabase.createClient }));

const { recordServerError } = await import("@/lib/record-server-error");

const session = Buffer.from(JSON.stringify({ access_token: "token-1" })).toString("base64url");
const signedIn = { path: "/stats?code=private", headers: { cookie: `sb-x-auth-token=base64-${session}`, "user-agent": "Safari" } };
const error = Object.assign(new Error("relation does not exist"), { digest: "123" });

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:1");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  supabase.rpc.mockReset().mockReturnValue({ abortSignal: async () => ({ error: null }) });
  supabase.createClient.mockReset().mockReturnValue({ rpc: supabase.rpc });
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("saves the real message as the signed-in user, without the query", async () => {
  await recordServerError(error, signedIn);
  expect(supabase.createClient.mock.calls[0][2]).toMatchObject({ global: { headers: { Authorization: "Bearer token-1" } } });
  expect(supabase.rpc).toHaveBeenCalledWith("record_app_error", expect.objectContaining({
    p_source: "server", p_message: "relation does not exist", p_digest: "123", p_path: "/stats", p_user_agent: "Safari",
  }));
});

it("saves nothing when nobody is signed in", async () => {
  await recordServerError(error, { path: "/", headers: {} });
  expect(supabase.rpc).not.toHaveBeenCalled();
});

it("never throws, because it runs while another error is being handled", async () => {
  supabase.rpc.mockReturnValue({ abortSignal: async () => { throw new Error("database down"); } });
  await expect(recordServerError(error, signedIn)).resolves.toBeUndefined();
});
