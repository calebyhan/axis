import { createAthlete, must } from "./support/athlete";
import { localSupabase } from "./support/local-supabase";
import { expect, test } from "./support/test";

const errorScreen = "Something went wrong";

test.describe("a crash", () => {
  // Requests answered by the service worker cannot be intercepted.
  test.use({ serviceWorkers: "block" });

  test("is saved with its cause and listed in Settings", async ({ page, athlete }) => {
    // The Load tab's code never arrives, as when a connection drops or an update interrupts it.
    await page.goto("/stats");
    await expect(page.getByRole("heading", { name: "What changed" })).toBeVisible();
    await page.route(/_next\/static\/chunks\/.*\.js/, (route) => route.abort());
    await page.getByRole("tab", { name: "Load" }).click();
    await expect(page.getByRole("heading", { name: errorScreen })).toBeVisible();

    const saved = () => must(athlete.admin.from("app_errors").select("*").eq("user_id", athlete.id));
    await expect.poll(async () => (await saved()).length).toBe(1);
    expect((await saved())[0]).toMatchObject({ source: "browser", name: "ChunkLoadError", path: "/stats", app_version: "local" });

    await page.unroute(/_next\/static\/chunks\/.*\.js/);
    await page.goto("/settings");
    await expect(page.getByText(/Loading chunk .* failed/)).toBeVisible();
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(page.getByText("None recorded.")).toBeVisible();
    expect(await saved()).toHaveLength(0);
  });

  test("without a connection is saved the next time the app opens", async ({ page, athlete, network }) => {
    await page.goto("/stats");
    await expect(page.getByRole("heading", { name: "What changed" })).toBeVisible();
    network.offline = true;
    await page.getByRole("tab", { name: "Load" }).click();
    await expect(page.getByRole("heading", { name: errorScreen })).toBeVisible();

    network.offline = false;
    await page.goto("/dashboard");
    await expect.poll(async () => (await must(athlete.admin.from("app_errors").select("name").eq("user_id", athlete.id)))).toEqual([{ name: "ChunkLoadError" }]);
  });
});

test("one account cannot see or add another's crash reports", async ({ athlete }) => {
  const report = (id: string, extra = {}) => ({
    p_id: id, p_occurred_at: new Date().toISOString(), p_source: "server", p_name: "Error", p_message: "secret", p_stack: null, p_digest: "42", p_path: "/", p_app_version: "1", p_user_agent: "x", ...extra,
  });
  const other = await createAthlete(localSupabase());
  expect((await other.supabase.rpc("record_app_error", report(crypto.randomUUID()))).error).toBeNull();
  expect(await must(athlete.supabase.from("app_errors").select("id"))).toEqual([]);
  const row = { user_id: other.id, source: "server", name: "Error", message: "x", path: "/", app_version: "1", user_agent: "x" };
  expect((await athlete.supabase.from("app_errors").insert(row)).error?.code).toBe("42501");

  // The browser's generic copy of an error the server already saved is not stored again.
  await other.supabase.rpc("record_app_error", report(crypto.randomUUID(), { p_source: "browser", p_message: "generic" }));
  expect(await must(other.supabase.from("app_errors").select("message"))).toEqual([{ message: "secret" }]);

  // A crash loop keeps only the newest 50, and a repeated report is stored once.
  const id = crypto.randomUUID();
  for (let i = 0; i < 55; i++) expect((await other.supabase.rpc("record_app_error", report(i < 2 ? id : crypto.randomUUID()))).error).toBeNull();
  expect(await must(other.supabase.from("app_errors").select("id"))).toHaveLength(50);
});
