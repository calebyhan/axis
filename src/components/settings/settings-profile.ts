import type { Profile } from "@/types";

/**
 * The profile fields Settings shows. Everything passed to a client component is readable in the
 * page source, so tokens and API keys must never be added here.
 */
const SETTINGS_PROFILE_FIELDS = [
  "id",
  "units",
  "accent_color",
  "display_name",
  "hr_zones",
  "hr_zone_method",
  "max_heart_rate",
  "pace_zones",
] as const satisfies readonly (keyof Profile)[];

export type SettingsProfile = Pick<Profile, (typeof SETTINGS_PROFILE_FIELDS)[number]>;

export function toSettingsProfile(profile: Profile): SettingsProfile {
  return Object.fromEntries(SETTINGS_PROFILE_FIELDS.map((field) => [field, profile[field]])) as unknown as SettingsProfile;
}
