import { after } from "next/server";
import type { getSession } from "@/lib/supabase/server";
import { normalizeTimeZone } from "@/lib/time-zone";

export async function rememberTimeZone(
  supabase: Awaited<ReturnType<typeof getSession>>["supabase"],
  userId: string,
  timeZone: string | null | undefined
) {
  const normalized = normalizeTimeZone(timeZone);
  if (!normalized) return;

  const { error } = await supabase.from("notification_preferences").upsert(
    {
      user_id: userId,
      timezone: normalized,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" }
  );

  if (error) {
    after(() => console.warn("[action] timezone preference update failed", error.message));
  }
}
