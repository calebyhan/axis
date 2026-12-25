"use client";

import { useEffect } from "react";
import { sendPendingCrashes } from "@/lib/crash-reports";

/** Sends crash reports that could not be sent when they happened. */
export function CrashReportSender() {
  useEffect(() => {
    sendPendingCrashes();
    window.addEventListener("online", sendPendingCrashes);
    return () => window.removeEventListener("online", sendPendingCrashes);
  }, []);

  return null;
}
