"use client";

import { ErrorScreen } from "@/components/ui/ErrorScreen";

export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorScreen error={error} retry={retry} message="This page couldn't load. Check your connection and try again." />;
}
