/** Reconnect delay for the nth consecutive failure: 1s, 2s, 4s … capped at 30s. */
export const backoffDelayMs = (attempt: number): number => Math.min(30_000, 1000 * 2 ** attempt);
