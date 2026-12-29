import type { Page } from "@playwright/test";
import { effortScore } from "../src/lib/lift-progress";
import { BENCH_PRESS, must, TIME_ZONE, type Athlete } from "./support/athlete";
import { expect, test } from "./support/test";

const DAY_MS = 86_400_000;
const PATH = `/stats/exercise/${BENCH_PRESS.id}`;

async function pickBenchPress(page: Page) {
  await page.getByLabel("Search exercises").fill("Test Bench");
  await page.getByRole("button", { name: /Test Bench Press/ }).first().click();
}

/** The newest saved workouts, by when they were saved. */
async function latestWorkout({ admin, id }: Athlete) {
  const [workout] = await must(admin.from("activities").select("id, start_time, duration, session_sets(set_number, reps, weight, rpe, feel)")
    .eq("user_id", id).eq("type", "workout").order("created_at", { ascending: false }).order("start_time", { ascending: false }).limit(1));
  return { ...workout, session_sets: workout.session_sets.toSorted((a, b) => a.set_number - b.set_number) };
}

/** A date as the athlete's phone writes it. */
const dateKey = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: TIME_ZONE });

test("a workout starts from the suggested set and saves how the exercise felt", async ({ page, athlete }) => {
  await page.goto("/log");
  await page.getByRole("button", { name: /^Start .*workout$/ }).click();
  await expect(page.getByText("Recent", { exact: true })).toBeVisible();
  await expect(page.locator("ul.card button").first()).toContainText("Test Bench Press");
  await pickBenchPress(page);

  // Ten weeks at 80 kg × 5, so one step up. 80 kg is 176.4 lbs.
  await expect(page.getByText("Try 181.4 lbs × 5.")).toBeVisible();
  await expect(page.locator('dialog[aria-labelledby="recent-stats-title"]')).toHaveCount(0);
  await expect(page.getByLabel("Weight (lbs)")).toHaveValue("181.4");
  await expect(page.getByLabel("Reps", { exact: true })).toHaveValue("5");
  await expect(page.getByText("How did it feel?")).toHaveCount(0);

  await page.getByRole("button", { name: "Log set 1" }).click();
  await page.getByRole("button", { name: "Decrease reps" }).click();
  await page.getByRole("button", { name: "Log set 2" }).click();
  await expect(page.getByLabel("Reps", { exact: true })).toHaveValue("4");
  await page.getByRole("button", { name: "Hard" }).click();
  await expect(page.getByRole("button", { name: "Hard" })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "History" }).click();
  await expect(page.getByRole("heading", { name: "Estimated 1RM", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();

  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByRole("heading", { name: "Workout saved" })).toBeVisible();
  const saved = await latestWorkout(athlete);
  expect(saved.session_sets.map(({ reps, rpe, feel }) => ({ reps, rpe, feel }))).toEqual([{ reps: 5, rpe: 9, feel: "hard" }, { reps: 4, rpe: 9, feel: "hard" }]);
  expect(saved.session_sets[0].weight).toBeCloseTo(181.4 / 2.20462, 2);
});

test.describe("history that arrives late", () => {
  // Requests made through the service worker cannot be held back.
  test.use({ serviceWorkers: "block" });

  let release = () => {};
  test.beforeEach(async ({ page }) => {
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/rest\/v1\/activities\?.*session_sets\.exercise_id/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/log");
    await page.getByRole("button", { name: /^Start .*workout$/ }).click();
    await pickBenchPress(page);
  });

  test("does not replace what was typed, but fills in the rest", async ({ page }) => {
    await page.getByLabel("Weight (lbs)").fill("95");
    release();
    await expect(page.getByText("Try 181.4 lbs × 5.")).toBeVisible();
    await expect(page.getByLabel("Weight (lbs)")).toHaveValue("95");
    await expect(page.getByLabel("Reps", { exact: true })).toHaveValue("5");
  });

  test("does not change a field that is about to be typed in", async ({ page }) => {
    const weight = page.getByLabel("Weight (lbs)");
    await weight.focus();
    release();
    await expect(page.getByText("Try 181.4 lbs × 5.")).toBeVisible();
    await expect(weight).toHaveValue("0");
    await weight.blur();
    await expect(weight).toHaveValue("181.4");
  });
});

test("a forgotten workout is logged on its own date, without a timer, next to one at the same minute", async ({ page, athlete }) => {
  const day = dateKey(new Date(Date.now() - 20 * DAY_MS));
  // Etc/GMT+12 is twelve hours behind UTC.
  const sameMinute = await must(athlete.admin.from("activities").insert({ user_id: athlete.id, type: "workout", source: "manual", start_time: `${day}T18:30:00-12:00`, duration: 60 }).select("id"));

  await page.goto("/log");
  await page.getByRole("button", { name: /Log past workout/ }).click();
  await page.getByLabel("Date").fill(day);
  await page.getByLabel("Start time").fill("18:30");
  await page.getByLabel("Minutes").fill("15");
  await page.getByRole("button", { name: "Add exercises" }).click();
  await expect(page.getByText(/, 1h 15m$/)).toBeVisible();
  await pickBenchPress(page);
  await page.getByRole("button", { name: "Log set 1" }).click();
  await expect(page.getByText(/this week/i)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /rest/i })).toHaveCount(0);
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByRole("heading", { name: "Workout saved" })).toBeVisible();

  const saved = await latestWorkout(athlete);
  expect(saved.id).not.toBe(sameMinute[0].id);
  expect(new Date(saved.start_time).toISOString().slice(0, 16)).toBe(new Date(`${day}T18:30:00-12:00`).toISOString().slice(0, 16));
  expect(saved.duration).toBe(4500);
  expect(saved.session_sets[0]).toMatchObject({ rpe: 7, feel: null });
});

test("a past run can be added and then corrected", async ({ page, athlete }) => {
  const runs = async () => must(athlete.admin.from("activities").select("id, start_time, duration, distance, suffer_score, notes").eq("user_id", athlete.id).eq("type", "manual_run"));
  const [first, second] = [3, 5].map((daysAgo) => dateKey(new Date(Date.now() - daysAgo * DAY_MS)));

  await page.goto("/log");
  await page.getByRole("button", { name: /Log run/ }).first().click();
  await page.getByLabel(/^Distance/).fill("3.1");
  await page.getByLabel("Date").fill(dateKey(new Date(Date.now() + 2 * DAY_MS)));
  await page.locator("form").evaluate((form: HTMLFormElement) => { form.noValidate = true; });
  await page.getByRole("button", { name: "Save run" }).click();
  await expect(page.getByText("A run can't start in the future.")).toBeVisible();
  await page.getByLabel("Date").fill(first);
  await page.getByLabel("Start time").fill("06:45");
  await page.getByRole("button", { name: "Save run" }).click();
  await expect(page.getByText("Run saved")).toBeVisible();
  const [added] = await runs();
  expect(new Date(added.start_time)).toEqual(new Date(`${first}T06:45:00-12:00`));

  await page.locator('a[href="/activity"]:visible').first().click();
  await page.locator(`a[href="/activity/${added.id}"]`).click();
  await page.getByRole("button", { name: "Edit run" }).click();
  await expect(page.getByLabel("Date")).toHaveValue(first);
  await page.getByLabel("Date").fill(second);
  await page.getByLabel(/^Notes/).fill("Hilly");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Edit run" })).toBeHidden();
  await expect(page.getByText("Hilly")).toBeVisible();
  // Distance was not touched, so it is exactly what was saved before.
  expect(await runs()).toEqual([{ ...added, start_time: expect.stringContaining(new Date(`${second}T06:45:00-12:00`).toISOString().slice(0, 16)), notes: "Hilly" }]);
});

test("a workout's rating can be changed and taken back without losing an older RPE", async ({ page, athlete }) => {
  const { id } = await latestWorkout(athlete);
  const sets = async () => (await must(athlete.admin.from("session_sets").select("rpe, feel").eq("activity_id", id))).slice(0, 1)[0];
  await page.goto(`/activity/${id}`);
  await expect(page.getByText("RPE 8").first()).toBeVisible();

  for (const [answer, expected] of [["Easy", { rpe: 6, feel: "easy" }], ["Easy", { rpe: 8, feel: null }]] as const) {
    await page.getByRole("button", { name: "Edit workout" }).click();
    await page.getByRole("button", { name: answer, exact: true }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("button", { name: "Edit workout" })).toBeVisible();
    expect(await sets()).toEqual(expected);
  }
});

test("an exercise has its own page, linked from Stats, workouts and Muscle lookup", async ({ page, athlete }) => {
  await page.goto("/stats?range=all");
  await page.getByRole("tab", { name: "Workout" }).click();
  await page.locator(`a[href="${PATH}"]`).first().click();
  await expect(page.getByRole("heading", { name: BENCH_PRESS.name, level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Estimated 1RM" })).toBeVisible();
  await expect(page.getByText(/^Level for \d+ sessions/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sessions" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.goto(`/activity/${(await latestWorkout(athlete)).id}`);
  await expect(page.getByRole("link", { name: BENCH_PRESS.name })).toHaveAttribute("href", PATH);
  await page.goto("/log/muscles");
  await page.getByLabel("Search exercises").fill("Test Bench");
  await page.getByRole("button", { name: /Test Bench Press/ }).click();
  await expect(page.getByRole("link", { name: "Full history" })).toHaveAttribute("href", PATH);

  await page.goto("/stats/exercise/not-an-id");
  await expect(page.getByText("Exercise not found")).toBeVisible();
});

test("a workout queued before exercises were rated still saves", async ({ athlete }) => {
  const start = new Date().toISOString();
  const set = { exercise_id: BENCH_PRESS.id, set_number: 1, reps: 5, weight: 80, rpe: 8.5 };
  const save = (sets: object[]) => athlete.supabase.rpc("save_workout_session", { p_start_time: start, p_duration: 60, p_day_type_id: null, p_sets: sets });
  expect((await save([set])).error).toBeNull();
  expect((await latestWorkout(athlete)).session_sets).toEqual([{ set_number: 1, reps: 5, weight: 80, rpe: 8.5, feel: null }]);
  expect((await save([{ ...set, feel: "brutal" }])).error).not.toBeNull();
});

test("stall detection in the database uses ratings, not RPE from before them", async ({ athlete }) => {
  const start = new Date().toISOString();
  const score = async (rpe: number, feel: string | null) => {
    const sets = [{ exercise_id: BENCH_PRESS.id, set_number: 1, reps: 5, weight: 90, rpe, feel }];
    await must(athlete.supabase.rpc("save_workout_session", { p_start_time: start, p_duration: 60, p_day_type_id: null, p_sets: sets }));
    const [row] = await must(athlete.supabase.rpc("exercise_session_stats", { p_from: start, p_before: new Date(Date.now() + DAY_MS).toISOString() }));
    return row.effort_score as number;
  };
  expect(await score(5, null)).toBeCloseTo(effortScore(90, 5, null));
  expect(await score(9, "hard")).toBeCloseTo(effortScore(90, 5, "hard"));
  expect(effortScore(90, 5, "hard")).toBeLessThan(effortScore(90, 5, null));
});
