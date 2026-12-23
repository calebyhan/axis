"use client";

import "./globals.css";
import { ErrorScreen } from "@/components/ui/ErrorScreen";

/** Replaces the root layout when the layout itself fails, so it brings its own document and styles. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body className="bg-background text-white antialiased">
        <title>Axis</title>
        <ErrorScreen error={error} retry={retry} message="Axis couldn't start. Check your connection and try again." />
      </body>
    </html>
  );
}
