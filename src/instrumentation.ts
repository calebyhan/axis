import type { Instrumentation } from "next";

/** Saves errors thrown on the server. The browser only ever sees a digest for these. */
export const onRequestError: Instrumentation.onRequestError = async (error, request) => {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const { recordServerError } = await import("@/lib/record-server-error");
  await recordServerError(error, request);
};
