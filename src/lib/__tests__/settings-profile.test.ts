import { expect, it } from "vitest";
import { toSettingsProfile } from "@/components/settings/settings-profile";
import type { Profile } from "@/types";

it("keeps tokens and keys out of what Settings sends to the browser", () => {
  const profile = {
    id: "user-1",
    units: "metric",
    max_heart_rate: 190,
    strava_access_token: "SECRET-access",
    strava_refresh_token: "SECRET-refresh",
    gemini_api_key: "SECRET-gemini",
  } as Profile;

  const sent = toSettingsProfile(profile);
  expect(sent).toMatchObject({ id: "user-1", units: "metric", max_heart_rate: 190 });
  expect(JSON.stringify(sent)).not.toContain("SECRET");
});
