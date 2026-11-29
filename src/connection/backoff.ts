export const backoffDelayMs = (attempt: number): number => Math.min(30_000, 1000 * 2 ** attempt);
