"use client";

import { useEffect, useState } from "react";
import { AccountSettings } from "@/components/settings/AccountSettings";
import { AiSettings } from "@/components/settings/AiSettings";
import { ApiAccessSettings } from "@/components/settings/ApiAccessSettings";
import { DataSettings } from "@/components/settings/DataSettings";
import { NotificationSettings } from "@/components/settings/NotificationSettings";
import { PreferencesSettings, type DisplayPreferences } from "@/components/settings/PreferencesSettings";
import { ProfileSettings } from "@/components/settings/ProfileSettings";
import { ScheduleSettings } from "@/components/settings/ScheduleSettings";
import { Section } from "@/components/settings/Section";
import { StravaSettings } from "@/components/settings/StravaSettings";
import type { SaveStatus } from "@/components/settings/save-status";
import type { SettingsProfile } from "@/components/settings/settings-profile";
import { HRZonesSettings } from "@/components/settings/zones/HRZonesSettings";
import { PaceZonesSettings } from "@/components/settings/zones/PaceZonesSettings";
import type { ZoneSuggestionsResponse } from "@/components/settings/zones/types";
import type { GeminiUsageSummary } from "@/lib/gemini/usage";
import type { AccessTokenSummary, DayType, NotificationPreferences, WeeklyScheduleRow } from "@/types";

interface Props {
  profile: SettingsProfile | null;
  schedule: WeeklyScheduleRow[];
  dayTypes: DayType[];
  notificationPreferences: NotificationPreferences | null;
  notificationSubscriptionCount: number;
  stravaConnected: boolean;
  stravaStatus: {
    connected: boolean;
    error: string | null;
    detail?: string | null;
  };
  geminiKeySet: boolean;
  geminiUsage: GeminiUsageSummary | null;
  accessTokens: AccessTokenSummary[];
}

function getStravaStatusError(error: string): string {
  if (error === "invalid_state") return "Strava connection could not be verified. Please try again.";
  if (error === "access_denied") return "Strava connection was cancelled.";
  if (error === "token_exchange_failed") return "Strava did not return valid access tokens. Please try again.";
  if (error === "save_failed") return "Strava connected, but Axis could not save the connection. Please try again.";
  return "Strava connection failed. Please try again.";
}

export function SettingsClient({
  profile,
  schedule,
  dayTypes,
  notificationPreferences,
  notificationSubscriptionCount,
  stravaConnected,
  stravaStatus,
  geminiKeySet,
  geminiUsage,
  accessTokens,
}: Props) {
  const [preferences, setPreferences] = useState<DisplayPreferences>({
    units: profile?.units ?? "imperial",
    accent: profile?.accent_color ?? "blue",
  });
  const [zoneSuggestions, setZoneSuggestions] = useState<ZoneSuggestionsResponse>({});
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ saving: false, saved: false, error: null });
  const { saving, saved, error: saveError } = saveStatus;

  useEffect(() => {
    let active = true;

    async function loadZoneSuggestions() {
      try {
        const response = await fetch("/api/zones/suggestions", { cache: "no-store" });
        const body = await response.json().catch(() => null) as ZoneSuggestionsResponse | null;
        if (!active || !response.ok) return;
        setZoneSuggestions(body ?? {});
      } catch {
        if (active) setZoneSuggestions({});
      }
    }

    void loadZoneSuggestions();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="flex flex-col gap-5">
      {(stravaStatus.connected || stravaStatus.error || saved || saveError) && (
        <div className="flex flex-col gap-3">
          {stravaStatus.connected && (
            <div className="rounded-xl bg-good-fill px-4 py-3 text-sm text-good">
              Strava connected.
            </div>
          )}
          {stravaStatus.error && (
            <div className="rounded-xl bg-bad-fill px-4 py-3 text-sm text-bad">
              {getStravaStatusError(stravaStatus.error)}
              {stravaStatus.detail && (
                <span className="block text-xs opacity-70 mt-1">({stravaStatus.detail})</span>
              )}
            </div>
          )}
          {saved && (
            <div className="rounded-xl bg-good-fill px-4 py-3 text-sm text-good">
              Settings saved.
            </div>
          )}
          {saveError && (
            <div className="rounded-xl bg-bad-fill px-4 py-3 text-sm text-bad">
              {saveError}
            </div>
          )}
        </div>
      )}

      <div className="mobile-landscape-stack grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <ScheduleSettings schedule={schedule} dayTypes={dayTypes} setSaveStatus={setSaveStatus} />

          <Section title="Heart rate">
            <HRZonesSettings
              initialZones={profile?.hr_zones}
              initialMethod={profile?.hr_zone_method}
              initialMaxHeartRate={profile?.max_heart_rate}
              stravaConnected={stravaConnected}
              suggestion={zoneSuggestions.hr ?? null}
              onSuggestionHandled={() => setZoneSuggestions((current) => ({ ...current, hr: null }))}
            />
          </Section>

          <Section title="Pace">
            <PaceZonesSettings
              initialZones={profile?.pace_zones}
              units={preferences.units}
              suggestion={zoneSuggestions.pace ?? null}
              onSuggestionHandled={() => setZoneSuggestions((current) => ({ ...current, pace: null }))}
            />
          </Section>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <div className="order-3 xl:order-1">
            <ProfileSettings initialDisplayName={profile?.display_name ?? null} saving={saving} setSaveStatus={setSaveStatus} />
          </div>

          <div className="order-4 xl:order-2">
            <PreferencesSettings
              preferences={preferences}
              setPreferences={setPreferences}
              saving={saving}
              setSaveStatus={setSaveStatus}
            />
          </div>

          <div className="order-5 xl:order-3">
            <NotificationSettings initialPreferences={notificationPreferences} subscriptionCount={notificationSubscriptionCount} />
          </div>

          <div className="order-1 xl:order-4">
            <StravaSettings profileId={profile?.id} connected={stravaConnected} setSaveStatus={setSaveStatus} />
          </div>

          <div className="order-2 xl:order-5">
            <AiSettings keySet={geminiKeySet} usage={geminiUsage} />
          </div>

          <div className="order-3 xl:order-6">
            <DataSettings />
          </div>

          <div className="order-6 xl:order-7">
            <ApiAccessSettings accessTokens={accessTokens} />
          </div>

          <div className="order-7">
            <AccountSettings />
          </div>
        </div>
      </div>
    </div>
  );
}
