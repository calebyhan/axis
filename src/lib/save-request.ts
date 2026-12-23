/**
 * Server actions report their own failures as `{ error }`, but a dropped connection rejects instead.
 * Folding that into the same shape keeps forms from being stuck in their saving state.
 */
export async function withSaveErrors<Result extends { error: string | null }>(
  save: () => Promise<Result>,
  connectionError: string
): Promise<Result | { error: string }> {
  try {
    return await save();
  } catch (err) {
    console.error("[save] request failed", String(err));
    return { error: connectionError };
  }
}
