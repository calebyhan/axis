import { must, TIME_ZONE } from "./support/athlete";
import { expect, test } from "./support/test";

test("every page opens", async ({ page }) => {
  for (const [path, heading] of [["/dashboard", "Dashboard"], ["/activity", "Activity"], ["/log", "Log"], ["/stats", "Stats"], ["/coach", "Coach"], ["/settings", "Settings"]]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: true, level: 1 }), path).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${path} fits the screen`).toBe(true);
  }
});

test("every Stats view opens", async ({ page }) => {
  for (const range of ["week", "month", "year", "all"]) {
    await page.goto(`/stats?range=${range}`);
    for (const tab of ["Overview", "Workout", "Running", "Body", "Load", "Plan"]) {
      await page.getByRole("tab", { name: tab }).click();
      await expect(page.getByRole("tabpanel").locator(".card, .stat-group, section").first(), `${range} ${tab}`).toBeVisible();
    }
  }
});

test("the dashboard shows this week's plan on the first visit and agrees with Stats about a deload", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByText(/\d of \d planned sessions/).filter({ visible: true })).toHaveCount(1);
  const reason = page.getByText(/your usual load/).filter({ visible: true });
  await expect(page.getByRole("heading", { name: "Deload due" })).toBeVisible();
  const advice = (await reason.innerText()).trim();

  await page.getByRole("link", { name: "Open Stats" }).click();
  await expect(page.getByText(advice).filter({ visible: true })).toHaveCount(1);
});

test("a run shows its route and opens the full map on request", async ({ page }) => {
  await page.goto("/activity");
  await page.getByRole("link", { name: /Park loop/ }).first().click();
  await expect(page.getByRole("button", { name: "Open interactive route map" })).toBeVisible();
  await expect(page.locator(".leaflet-container")).toHaveCount(0);
  await page.getByRole("button", { name: "Open interactive route map" }).click();
  await expect(page.locator(".leaflet-container")).toBeVisible();
});

test("activities show the date they happened on for the athlete", async ({ page, athlete }) => {
  const latest = (await must(athlete.admin.from("activities").select("start_time").eq("user_id", athlete.id).order("start_time", { ascending: false }).limit(1)))[0];
  const date = new Date(latest.start_time).toLocaleDateString("en-US", { timeZone: TIME_ZONE, weekday: "short", month: "short", day: "numeric" });
  await page.goto("/activity");
  await expect(page.locator('a[href^="/activity/"]').first()).toContainText(date);
  await page.waitForTimeout(500);
  await expect(page.locator('a[href^="/activity/"]').first()).toContainText(date);
});
