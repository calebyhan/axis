import { expect, test as base, type Page } from "@playwright/test";
import { APP_PORT } from "../../playwright.config";
import { addTraining, createAthlete, type Athlete } from "./athlete";
import { localSupabase } from "./local-supabase";
import { startNetwork, type Network } from "./network";

interface Fixtures {
  network: Network;
  athlete: Athlete;
  /** Errors nobody handled. Every test fails if there are any, unless it empties this list. */
  pageErrors: string[];
}

/** Signed in as a new athlete with months of training. */
export const test = base.extend<Fixtures>({
  network: async ({}, provide) => {
    const network = await startNetwork(APP_PORT);
    await provide(network);
    await network.close();
  },
  baseURL: async ({ network }, provide) => provide(network.url),
  athlete: [async ({ context }, provide) => {
    const athlete = await createAthlete(localSupabase());
    await addTraining(athlete);
    await context.addCookies(athlete.cookies.map((cookie) => ({ ...cookie, domain: "localhost", path: "/" })));
    await provide(athlete);
  }, { auto: true }],
  pageErrors: [async ({ page }, provide) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await provide(errors);
    expect(errors).toEqual([]);
  }, { auto: true }],
});

/** Resolves once the service worker is in charge, as it is from the second time the app is opened. */
export async function openInstalledApp(page: Page) {
  await page.goto("/dashboard");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.reload();
  await expect(page.getByRole("heading", { name: "This week" })).toBeVisible();
}

export { expect };
