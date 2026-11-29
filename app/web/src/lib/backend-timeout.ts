/**
 * How long the web proxy waits for the backend, per path (milliseconds).
 * Brain writes (notes, cards, pushing the daily log) rebuild the map and the graph, so they
 * get a minute; a pushed daily log saved but showed "unavailable" at 12 s (2026-11-29).
 */
export function backendTimeout(path: string, slow: boolean): number {
  if (
    path.startsWith("notes/") ||
    path.startsWith("yggdras/cards/") ||
    path === "application/daily-log/push"
  ) {
    return 60000;
  }
  if (slow) return 45000;
  if (path === "application/agents/reviews/resolve") return 30000;
  return 12000;
}
