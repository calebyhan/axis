import { expect, openInstalledApp, test } from "./support/test";
import { must } from "./support/athlete";

test("a slow connection shows the saved page, then refreshes it once", async ({ page, network }) => {
  await openInstalledApp(page);
  network.pageDelayMs = 5000;
  const refreshes: string[] = [];
  await page.reload({ waitUntil: "commit" });
  await expect(page.getByText("Showing saved data")).toBeVisible({ timeout: 4500 });
  await expect(page.getByRole("heading", { name: "This week" })).toBeVisible();
  page.on("request", (request) => {
    const headers = request.headers();
    if (request.url().includes("_rsc") && !headers["next-router-prefetch"] && !headers["next-router-segment-prefetch"]) refreshes.push(request.url());
  });
  await expect(page.getByText("Showing saved data")).toBeHidden({ timeout: 10_000 });
  await page.waitForTimeout(6000);
  expect(refreshes).toHaveLength(1);
});

// Safari dropped whatever was loading when a new version took over a running app. The moment is narrow,
// so several are tried. With that bug back, about two in three of these fail.
for (const waitMs of [700, 800, 900, 1100]) {
  test(`Stats opens while the app is updating (tapped after ${waitMs} ms)`, async ({ page, network, browserName }) => {
    test.skip(browserName !== "webkit", "Only Safari drops files");
    network.oldServiceWorker = true;
    await openInstalledApp(page);
    // A phone has files from many earlier versions, and none from the new one.
    await page.evaluate(async () => {
      const name = (await caches.keys()).find((key) => key.endsWith("-static"))!;
      await caches.delete(name);
      const cache = await caches.open(name);
      for (let i = 0; i < 300; i++) await cache.put(`/_next/static/chunks/old-${i}.js`, new Response("x".repeat(60_000)));
    });

    network.oldServiceWorker = false;
    network.pageDelayMs = 250;
    network.fileDelayMs = 120;
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(waitMs);
    await page.locator('a[href="/stats"]:visible').first().click();
    await expect(page.getByRole("heading", { name: "What changed" })).toBeVisible();
  });
}

test("a workout finished without a connection is kept and syncs later, once", async ({ page, network, athlete }) => {
  const countWorkouts = async () => (await must(athlete.admin.from("activities").select("id").eq("user_id", athlete.id).eq("type", "workout"))).length;
  const before = await countWorkouts();
  await openInstalledApp(page);
  await page.goto("/log");
  await page.getByRole("button", { name: /^Start .*workout$/ }).click();
  await page.getByRole("textbox", { name: "Search exercises" }).or(page.getByRole("searchbox", { name: "Search exercises" })).fill("Test Bench");
  await page.getByRole("button", { name: /Test Bench Press/ }).first().click();
  const history = page.locator('dialog[aria-labelledby="recent-stats-title"]');
  await expect(history).toBeVisible();
  await history.getByRole("button", { name: "Close" }).click();
  await expect(history).toBeHidden();
  await page.getByRole("button", { name: "Increase Weight" }).click();

  network.offline = true;
  await page.getByRole("button", { name: "Log set 1" }).click();
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByText("This workout will sync by itself")).toBeVisible({ timeout: 20_000 });
  expect(await countWorkouts()).toBe(before);

  network.offline = false;
  await page.goto("/log");
  await expect.poll(countWorkouts).toBe(before + 1);
  await expect(page.getByRole("heading", { name: "Waiting to sync" })).toBeHidden();
  await page.reload();
  await page.waitForTimeout(1000);
  expect(await countWorkouts()).toBe(before + 1);
});
