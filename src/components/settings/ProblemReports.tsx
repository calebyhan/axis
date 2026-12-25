"use client";

import { useState } from "react";
import useSWR from "swr";
import type { CrashReport } from "@/lib/crash-reports";
import { createClient } from "@/lib/supabase/client";

type StoredError = CrashReport & { source: "browser" | "server" };

async function loadErrors(): Promise<StoredError[]> {
  const { data, error } = await createClient()
    .from("app_errors")
    .select("id, occurred_at, source, name, message, stack, digest, path, app_version, user_agent")
    .order("occurred_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return data as StoredError[];
}

function asText(errors: StoredError[]): string {
  return errors
    .map((e) => [`${e.occurred_at} ${e.path} (${e.source}, version ${e.app_version})`, `${e.name}: ${e.message}`, e.digest && `Code ${e.digest}`, e.user_agent, e.stack].filter(Boolean).join("\n"))
    .join("\n\n");
}

export function ProblemReports() {
  const { data: errors, error, mutate } = useSWR("app-errors", loadErrors);
  const [status, setStatus] = useState<{ text: string; failed: boolean } | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(asText(errors ?? []));
      setStatus({ text: "Copied.", failed: false });
    } catch {
      setStatus({ text: "Could not copy. Please try again.", failed: true });
    }
  }

  async function clear() {
    const { error: failure } = await createClient().from("app_errors").delete().in("id", (errors ?? []).map(({ id }) => id));
    if (failure) {
      setStatus({ text: "Could not clear the list. Please try again.", failed: true });
      return;
    }
    setStatus(null);
    await mutate();
  }

  return (
    <>
      <div>
        <div className="text-[0.9375rem] font-medium">Recent problems</div>
        <div className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted">
          {error ? "Could not load the list." : errors?.length === 0 ? "None recorded." : "Saved when an error screen appears, to help find the cause."}
        </div>
      </div>
      {!!errors?.length && (
        <>
          <ul className="flex flex-col gap-2">
            {errors.slice(0, 3).map((item) => (
              <li key={item.id} className="rounded-xl bg-fill px-3.5 py-2.5">
                <div className="break-words text-sm line-clamp-2">{item.message || item.name}</div>
                <div className="mt-0.5 text-xs text-muted">
                  {new Date(item.occurred_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}, {item.path}
                </div>
              </li>
            ))}
          </ul>
          {errors.length > 3 && <div className="text-xs text-muted">And {errors.length - 3} more.</div>}
          {status && <div role="status" className={`text-xs ${status.failed ? "text-bad" : "text-good"}`}>{status.text}</div>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => void copy()} className="btn w-full">Copy details</button>
            <button type="button" onClick={() => void clear()} className="btn w-full">Clear</button>
          </div>
        </>
      )}
    </>
  );
}
