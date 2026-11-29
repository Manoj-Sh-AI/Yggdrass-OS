/**
 * One colour per folder, the same in the graph, Notes, Tasks, Calendar and Today (Manoj,
 * 2026-11-29). Life areas keep the graph's hues; every new folder gets a hue from its number
 * alone (a golden-angle step, nudged away from the hues already taken by the life areas and
 * by lower-numbered folders), so adding or removing a folder never repaints another.
 * Mirrors app/web/src/lib/folder-colors.ts and the graph viewer (viewer_template.html).
 */
export const AREA_HUE: Record<string, number> = {
  "01-health": 150,
  "02-relationships": 330,
  "03-work-career": 212,
  "04-learning": 40,
  "05-money": 178,
  "06-purpose": 268,
  "07-home-admin": 22,
  "08-rest-joy": 2,
};
const FIXED = Object.values(AREA_HUE);
const cache = new Map<number, number>();
const distance = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

/** The hue of user folder number `code` (20 and up). */
export function folderHue(code: number): number {
  const known = cache.get(code);
  if (known !== undefined) return known;
  const taken = [...FIXED];
  for (let c = 20; c < code; c++) taken.push(folderHue(c));
  let hue = (90 + (code - 20) * 137.508) % 360;
  for (const gap of [20, 14, 8, 0]) {
    let x = hue;
    let steps = 0;
    const near = (v: number) => taken.some((t) => distance(v, t) < gap);
    while (near(x) && steps < 36) {
      x = (x + 10) % 360;
      steps++;
    }
    if (!near(x)) {
      hue = x;
      break;
    }
  }
  const out = Math.round(hue) % 360;
  cache.set(code, out);
  return out;
}

/** A folder value ("04-learning", "20-yggdras-log", "cross", anything else = cross). */
export function folderColor(folder?: string | null): string {
  const value = folder || "cross";
  if (value in AREA_HUE) return `hsl(${AREA_HUE[value]}, 55%, 55%)`;
  const code = /^(\d{2})-/.exec(value)?.[1];
  if (code && Number(code) >= 20) return `hsl(${folderHue(Number(code))}, 55%, 55%)`;
  return "hsl(220, 8%, 55%)"; // Cross: a quiet grey, as in the graph
}

/** A task's `area` is a folder only when it looks like one ("work" from old tasks is not). */
export function asFolder(area?: string | null): string {
  return area && /^(cross|\d{2}-[a-z0-9-]+)$/.test(area) ? area : "cross";
}
