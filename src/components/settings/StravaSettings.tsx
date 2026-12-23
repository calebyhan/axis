"use client";

import { useState } from "react";
import Link from "next/link";
import { Section } from "@/components/settings/Section";
import type { SetSaveStatus } from "@/components/settings/save-status";
import { createClient } from "@/lib/supabase/client";

export function StravaSettings({ profileId, connected, setSaveStatus }: {
  profileId: string | undefined;
  connected: boolean;
  setSaveStatus: SetSaveStatus;
}) {
  const supabase = createClient();
  const [disconnecting, setDisconnecting] = useState(false);

  async function handleDisconnectStrava() {
    if (!profileId || disconnecting) return;
    setDisconnecting(true);
    const { error } = await supabase
      .from("profiles")
      .update({ strava_access_token: null, strava_refresh_token: null, token_expires_at: null })
      .eq("id", profileId);
    setDisconnecting(false);
    if (error) setSaveStatus((prev) => ({ ...prev, error: "Failed to disconnect Strava. Please try again." }));
    else window.location.reload();
  }

  return (
    <Section title="Strava">
      <div className="card p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between xl:flex-col xl:items-stretch">
        <div>
          <div className="text-[0.9375rem] font-medium">
            {connected ? "Connected" : "Not connected"}
          </div>
          <div className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted">
            {connected
              ? "Activities sync automatically"
              : "Connect to sync runs automatically"}
          </div>
        </div>
        {connected ? (
          <button
            type="button"
            onClick={handleDisconnectStrava}
            disabled={disconnecting}
            className="btn btn-danger btn-sm"
          >
            {disconnecting ? "Disconnecting…" : "Disconnect"}
          </button>
        ) : (
          <Link
            href="/api/strava/connect"
            className="btn !bg-[#FC4C02]"
          >
            Connect Strava
          </Link>
        )}
      </div>
    </Section>
  );
}
