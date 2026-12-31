/**
 * Keeps one instance per page across hot reloads in development. Without this, editing a
 * game module gives the reloaded code a fresh, empty director/store while the running
 * game still lives in the old one (and keys like E stop reaching the game).
 */
export function keep<T>(key: string, make: () => T): T {
  const g = globalThis as unknown as Record<string, T | undefined>;
  const k = `__chalkhouse_${key}`;
  return (g[k] ??= make());
}
