import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

/**
 * Load once, keep it (Manoj, 2026-12-04: "it should not fetch from the API every time we
 * switch"). A small stale-while-revalidate store: a screen shows what is cached at once and
 * never a spinner for data it already has; it refreshes quietly when the data is older than
 * `maxAge`, after a change (`invalidate`), and when the app comes back to the foreground.
 * Screens asking for the same key share one request. Entries can be saved to the phone
 * (`persist`) so a cold start opens with the last data too.
 */
type Entry<T> = {
  value?: T;
  at: number; // when the value was fetched; 0 = stale
  pending?: Promise<T>;
  error?: string;
  failedAt?: number; // when the last load failed; automatic reloads wait RETRY_AFTER
};

/** After a failed load, screens wait this long before trying again on their own. */
export const RETRY_AFTER = 30000;

const entries = new Map<string, Entry<unknown>>();
const listeners = new Map<string, Set<() => void>>();
let saver: ((key: string, value: unknown) => void) | null = null;

function notify(key: string) {
  listeners.get(key)?.forEach((l) => l());
}

/** Where entries marked `persist` are written (set once at start-up; see persist.ts). */
export function setSaver(save: typeof saver) {
  saver = save;
}

/** Seed an entry from the phone's copy (start-up), unless fresher data is already here. */
export function seed<T>(key: string, value: T, at: number) {
  const entry = entries.get(key);
  if (entry?.value !== undefined) return;
  entries.set(key, { value, at: Math.min(at, Date.now()) });
  notify(key);
}

export function peek<T>(key: string): T | undefined {
  return entries.get(key)?.value as T | undefined;
}

/** Fetch now unless a request for this key is already running; keeps the old value meanwhile. */
export function load<T>(
  key: string,
  loader: () => Promise<T>,
  options: { persist?: boolean } = {},
): Promise<T> {
  const entry = (entries.get(key) as Entry<T> | undefined) ?? { at: 0 };
  if (entry.pending) return entry.pending;
  const pending = loader().then(
    (value) => {
      entries.set(key, { value, at: Date.now() });
      if (options.persist && saver) saver(key, value);
      notify(key);
      return value;
    },
    (e: unknown) => {
      const current = entries.get(key) as Entry<T> | undefined;
      entries.set(key, {
        ...current,
        at: current?.at ?? 0,
        pending: undefined,
        error: e instanceof Error ? e.message : "Could not load.",
        failedAt: Date.now(),
      });
      console.warn(`store: ${key} failed`, e instanceof Error ? e.message : e);
      notify(key);
      throw e;
    },
  );
  entries.set(key, { ...entry, pending, error: undefined });
  notify(key);
  return pending;
}

/** Fetch only if there is nothing yet or it is older than maxAge (prefetch at start-up). */
export function ensure<T>(
  key: string,
  loader: () => Promise<T>,
  maxAge: number,
  options: { persist?: boolean } = {},
) {
  const entry = entries.get(key);
  if (entry?.pending) return entry.pending as Promise<T>;
  if (entry?.value !== undefined && Date.now() - entry.at < maxAge)
    return Promise.resolve(entry.value as T);
  return load(key, loader, options);
}

/** Mark every key with this prefix stale; screens showing them refresh in the background. */
export function invalidate(prefix: string) {
  for (const [key, entry] of entries)
    if (key.startsWith(prefix)) {
      entries.set(key, { ...entry, at: 0, failedAt: undefined });
      notify(key);
    }
}

/** Forget everything (sign-out). */
export function clearStore() {
  entries.clear();
  listeners.forEach((set, key) => set.forEach(() => notify(key)));
}

export function useStore<T>(
  key: string,
  loader: () => Promise<T>,
  options: { active?: boolean; maxAge?: number; persist?: boolean } = {},
) {
  const { active = true, maxAge = 60000, persist = false } = options;
  const [, setTick] = useState(0);
  const [retry, setRetry] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  useEffect(() => {
    const listener = () => setTick((t) => t + 1);
    const set = listeners.get(key) ?? new Set();
    set.add(listener);
    listeners.set(key, set);
    return () => {
      set.delete(listener);
    };
  }, [key]);
  const entry = entries.get(key) as Entry<T> | undefined;
  const stale = !entry || Date.now() - entry.at >= maxAge;
  const failedAt = entry?.failedAt;
  useEffect(() => {
    if (!active || !stale || entry?.pending) return;
    // A failed load is not retried at once (that loop filled the phone's memory and got
    // the app killed, 2026-12-04); it waits RETRY_AFTER, then tries again.
    const wait = failedAt ? failedAt + RETRY_AFTER - Date.now() : 0;
    if (wait > 0) {
      const timer = setTimeout(() => setRetry((n) => n + 1), wait);
      return () => clearTimeout(timer);
    }
    void load(key, () => loaderRef.current(), { persist }).catch(() => {});
  }, [active, key, stale, entry?.pending, failedAt, retry, persist]);
  useEffect(() => {
    if (!active) return;
    const sub = AppState.addEventListener("change", (state) => {
      const current = entries.get(key);
      if (state === "active" && (!current || Date.now() - current.at >= maxAge))
        void load(key, () => loaderRef.current(), { persist }).catch(() => {});
    });
    return () => sub.remove();
  }, [active, key, maxAge, persist]);
  return {
    data: entry?.value,
    /** True only when there is nothing to show yet (first ever load). */
    loading: entry?.value === undefined && !entry?.error,
    refreshing: !!entry?.pending,
    error: entry?.value === undefined ? entry?.error || "" : "",
    refresh: () =>
      load(key, () => loaderRef.current(), { persist }).catch(() => {}),
  };
}
