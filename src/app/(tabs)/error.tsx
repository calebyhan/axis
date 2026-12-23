"use client";

import { ErrorScreen } from "@/components/ui/ErrorScreen";

export default function TabError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <ErrorScreen
      error={error}
      retry={retry}
      message="This page couldn't load. If you have a workout in progress, it's still saved on this device."
    />
  );
}
