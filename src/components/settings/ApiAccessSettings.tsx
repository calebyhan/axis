"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createAccessToken, revokeAccessToken } from "@/app/(tabs)/settings/actions";
import { useHydrated } from "@/hooks/useHydrated";
import { Section } from "@/components/settings/Section";
import type { AccessTokenSummary } from "@/types";

export function ApiAccessSettings({ accessTokens }: {
  accessTokens: AccessTokenSummary[];
}) {
  const { refresh } = useRouter();
  const hydrated = useHydrated();
  const [newTokenName, setNewTokenName] = useState("");
  const [newTokenValue, setNewTokenValue] = useState<string | null>(null);
  const [tokenStatus, setTokenStatus] = useState<{ creating: boolean; error: string | null }>({ creating: false, error: null });
  const [revokingTokenId, setRevokingTokenId] = useState<string | null>(null);

  async function handleCreateToken() {
    if (!newTokenName.trim() || tokenStatus.creating) return;
    setTokenStatus({ creating: true, error: null });
    const { token, error } = await createAccessToken(newTokenName.trim());
    if (error) {
      setTokenStatus({ creating: false, error });
      return;
    }
    setNewTokenName("");
    setNewTokenValue(token);
    setTokenStatus({ creating: false, error: null });
    refresh();
  }

  async function handleRevokeToken(tokenId: string) {
    if (revokingTokenId) return;
    setRevokingTokenId(tokenId);
    await revokeAccessToken(tokenId);
    setRevokingTokenId(null);
    refresh();
  }

  return (
    <Section title="API access">
      <div className="card p-5 flex flex-col gap-3">
        <div className="text-xs text-muted">
          Generate a personal access token to fetch your Axis data from other apps or scripts.
          Read-only: activities, workouts, body weight, and weekly stats.
        </div>

        {newTokenValue && (
          <div className="flex flex-col gap-2 rounded-xl bg-good-fill p-4">
            <div className="text-xs text-good">
              Copy this token now. It won&apos;t be shown again.
            </div>
            <code className="break-all selectable rounded-lg bg-fill px-3 py-2 text-xs text-white">
              {newTokenValue}
            </code>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(newTokenValue)}
                className="btn btn-sm flex-1"
              >
                Copy
              </button>
              <button
                type="button"
                onClick={() => setNewTokenValue(null)}
                className="btn btn-sm flex-1"
              >
                Done
              </button>
            </div>
          </div>
        )}

        {accessTokens.length > 0 && (
          <div className="flex flex-col gap-2">
            {accessTokens.map((token) => (
              <div
                key={token.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-fill px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="text-sm truncate">{token.name}</div>
                  <div className="text-xs text-muted truncate">
                    {token.token_prefix}…, {token.last_used_at ? `used ${hydrated ? new Date(token.last_used_at).toLocaleDateString() : ""}` : "never used"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRevokeToken(token.id)}
                  disabled={revokingTokenId === token.id}
                  className="btn btn-danger btn-sm shrink-0"
                >
                  {revokingTokenId === token.id ? "Revoking…" : "Revoke"}
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-2">
          <input
            type="text"
            value={newTokenName}
            onChange={(e) => setNewTokenName(e.target.value)}
            placeholder='Token name (e.g. "My phone shortcut")'
            className="field"
          />
          <button
            type="button"
            onClick={handleCreateToken}
            disabled={tokenStatus.creating || !newTokenName.trim()}
            className="btn w-full"
          >
            {tokenStatus.creating ? "Generating…" : "Generate token"}
          </button>
        </div>
        {tokenStatus.error && <div className="text-xs text-bad">{tokenStatus.error}</div>}

        <div className="-mx-5 h-px bg-line" />

        <div className="text-xs text-muted">
          Send it as a bearer token:
        </div>
        <code className="break-all selectable rounded-lg bg-fill px-3 py-2 text-xs text-white">
          {'curl -H "Authorization: Bearer axis_pat_..." https://<your-domain>/api/v1/activities'}
        </code>
        <div className="text-xs text-muted">
          Endpoints: /api/v1/activities, /api/v1/activities/{"{id}"}, /api/v1/workouts,
          /api/v1/workouts/{"{id}"}, /api/v1/body-weight, /api/v1/stats/weekly
        </div>
      </div>
    </Section>
  );
}
