import { File, Paths } from "expo-file-system";
import { seed, setSaver } from "./store";

/**
 * The phone's copy of cached data (2026-12-04): planning snapshots are saved as JSON files so
 * a cold start shows the last data at once, then refreshes. Small and private to the app;
 * never read into code as constants. A failure here only means a slower first screen.
 */
const INDEX = "yggdras-cache-index.json";
const MAX_BYTES = 1_500_000; // stay well under what a single file read should hold

function file(name: string) {
  return new File(Paths.document, name);
}

function safe(key: string) {
  return "yggdras-cache-" + key.replace(/[^a-zA-Z0-9-]/g, "_") + ".json";
}

type Index = Record<string, { name: string; at: number }>;

async function readIndex(): Promise<Index> {
  try {
    const f = file(INDEX);
    if (!f.exists) return {};
    return JSON.parse(await f.text()) as Index;
  } catch {
    return {};
  }
}

/** Load the phone's copy into the store, then save every later update back. */
export async function startPersistence() {
  const index = await readIndex();
  for (const [key, { name, at }] of Object.entries(index)) {
    try {
      const f = file(name);
      if (f.exists) seed(key, JSON.parse(await f.text()), at);
    } catch {
      // a damaged copy is ignored: the screen loads from the server instead
    }
  }
  setSaver((key, value) => {
    try {
      const text = JSON.stringify(value);
      if (text.length > MAX_BYTES) return;
      const name = safe(key);
      file(name).write(text);
      index[key] = { name, at: Date.now() };
      file(INDEX).write(JSON.stringify(index));
    } catch {
      // saving is best effort
    }
  });
}

/** Sign-out: forget the phone's copy. */
export async function clearPersistence() {
  const index = await readIndex();
  for (const { name } of Object.values(index))
    try {
      file(name).delete();
    } catch {
      // already gone
    }
  try {
    file(INDEX).delete();
  } catch {
    // already gone
  }
}
