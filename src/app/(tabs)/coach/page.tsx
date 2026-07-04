export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { CoachClient } from "@/components/coach/CoachClient";
import type { CoachConversation, CoachMessage, Goal } from "@/types";

export default async function CoachPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const [{ data: profile }, { data: goals }, { data: conversations }] = await Promise.all([
    supabase.from("profiles").select("gemini_api_key").eq("id", user.id).single(),
    supabase
      .from("goals")
      .select("*")
      .order("status", { ascending: true })
      .order("target_date", { ascending: true, nullsFirst: false }),
    supabase
      .from("coach_conversations")
      .select("*")
      .order("updated_at", { ascending: false }),
  ]);

  const mostRecentConversation = (conversations ?? [])[0] as CoachConversation | undefined;
  let initialMessages: CoachMessage[] = [];
  if (mostRecentConversation) {
    const { data } = await supabase
      .from("coach_messages")
      .select("*")
      .eq("conversation_id", mostRecentConversation.id)
      .order("created_at", { ascending: true });
    initialMessages = data ?? [];
  }

  return (
    <div className="page-shell">
      <div className="page-header">
        <div>
          <h1 className="page-title">Coach</h1>
        </div>
      </div>
      <CoachClient
        geminiKeySet={!!profile?.gemini_api_key}
        initialGoals={(goals ?? []) as Goal[]}
        initialConversations={(conversations ?? []) as CoachConversation[]}
        initialActiveConversationId={mostRecentConversation?.id ?? null}
        initialMessages={initialMessages}
      />
    </div>
  );
}
