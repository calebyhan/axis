"use client";

import { useRouter } from "next/navigation";
import { Section } from "@/components/settings/Section";
import { deleteAxisCaches } from "@/lib/pwa/offline-caches";
import { createClient } from "@/lib/supabase/client";

export function AccountSettings() {
  const supabase = createClient();
  const { push } = useRouter();

  return (
    <Section title="Account">
      <button
        type="button"
        onClick={async () => {
          await deleteAxisCaches();
          await supabase.auth.signOut();
          push("/login");
        }}
        className="btn btn-danger w-full"
      >
        Sign out
      </button>
    </Section>
  );
}
