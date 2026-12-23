"use client";

import { useEffect } from "react";
import { MessageScreen } from "@/components/ui/MessageScreen";

interface Props {
  error: unknown;
  retry: () => void;
  message: string;
}

export function ErrorScreen({ error, retry, message }: Props) {
  useEffect(() => {
    console.error("[error-screen]", error);
  }, [error]);

  function handleRetry() {
    // A page left open across a deploy asks for code that no longer exists. Only a reload fixes that.
    if (error instanceof Error && error.name === "ChunkLoadError") window.location.reload();
    else retry();
  }

  // Server errors reach the browser with their details removed. The digest finds them in the logs.
  const digest = error instanceof Error && "digest" in error ? String(error.digest) : null;

  return (
    <MessageScreen title="Something went wrong" message={message}>
      <button type="button" onClick={handleRetry} className="btn btn-primary">Try again</button>
      {/* A full page load on purpose: client-side navigation may be what broke. */}
      <a href="/dashboard" className="btn">Go to dashboard</a>
      {digest && <p className="selectable mt-3 text-xs text-faint">Error code {digest}</p>}
    </MessageScreen>
  );
}
