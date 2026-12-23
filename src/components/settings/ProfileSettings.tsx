"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveProfile } from "@/app/(tabs)/settings/actions";
import { Section } from "@/components/settings/Section";
import type { SetSaveStatus } from "@/components/settings/save-status";

export function ProfileSettings({ initialDisplayName, saving, setSaveStatus }: {
  initialDisplayName: string | null;
  saving: boolean;
  setSaveStatus: SetSaveStatus;
}) {
  const { refresh } = useRouter();
  const [displayName, setDisplayName] = useState(initialDisplayName ?? "");
  const [displayNameDraft, setDisplayNameDraft] = useState(initialDisplayName ?? "");

  async function handleDisplayNameSave() {
    if (saving) return;
    const normalized = displayNameDraft.trim();
    if (normalized === displayName) return;

    setSaveStatus({ saving: true, saved: false, error: null });
    const { error } = await saveProfile({ display_name: normalized || null });

    if (error) {
      setSaveStatus({ saving: false, saved: false, error: "Failed to save settings. Please try again." });
      return;
    }

    setDisplayName(normalized);
    setDisplayNameDraft(normalized);
    setSaveStatus({ saving: false, saved: true, error: null });
    setTimeout(() => setSaveStatus((prev) => ({ ...prev, saved: false })), 2000);
    refresh();
  }

  return (
    <Section title="Profile">
      <div className="card p-5 flex flex-col gap-3">
        <div>
          <div className="text-[0.9375rem] font-medium">Display name</div>
          <div className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted">
            Leave blank to use your Google account name automatically.
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="display-name"
            aria-label="Display name"
            type="text"
            value={displayNameDraft}
            onChange={(e) => setDisplayNameDraft(e.target.value)}
            placeholder="Use Google name"
            className="field min-w-0 flex-1"
          />
          <button
            type="button"
            onClick={() => void handleDisplayNameSave()}
            disabled={saving || displayNameDraft.trim() === displayName}
            className="btn"
          >
            Save
          </button>
        </div>
      </div>
    </Section>
  );
}
