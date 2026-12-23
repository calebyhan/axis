export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getGeminiUsageSummary } from "@/lib/gemini/usage";
import { SettingsClient } from "@/components/settings/SettingsClient";
import { toSettingsProfile } from "@/components/settings/settings-profile";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ strava_connected?: string; strava_error?: string; detail?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const [
    { data: profile },
    { data: schedule },
    { data: dayTypes },
    { data: notificationPreferences },
    { count: notificationSubscriptionCount },
    { data: accessTokens },
  ] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase
      .from("weekly_schedule")
      .select("*")
      .eq("user_id", user.id)
      .order("day_of_week"),
    supabase.from("day_types").select("*").order("name"),
    supabase.from("notification_preferences").select("*").eq("user_id", user.id).maybeSingle(),
    supabase
      .from("push_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id),
    supabase
      .from("access_tokens")
      .select("id, name, token_prefix, created_at, last_used_at")
      .eq("user_id", user.id)
      .is("revoked_at", null)
      .order("created_at", { ascending: false }),
  ]);

  const stravaConnected = !!profile?.strava_access_token;
  const geminiKeySet = !!profile?.gemini_api_key;
  const geminiUsage = geminiKeySet ? await getGeminiUsageSummary(user.id) : null;

  return (
    <div className="page-shell">
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings</h1>
        </div>
      </div>
      <SettingsClient
        profile={profile ? toSettingsProfile(profile) : null}
        schedule={schedule ?? []}
        dayTypes={dayTypes ?? []}
        notificationPreferences={notificationPreferences}
        notificationSubscriptionCount={notificationSubscriptionCount ?? 0}
        stravaConnected={stravaConnected}
        geminiKeySet={geminiKeySet}
        geminiUsage={geminiUsage}
        accessTokens={accessTokens ?? []}
        stravaStatus={{
          connected: params.strava_connected === "1",
          error: params.strava_error ?? null,
          detail: params.detail ?? null,
        }}
      />
    </div>
  );
}
