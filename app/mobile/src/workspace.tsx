import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import * as SecureStore from "expo-secure-store";
import { api } from "./api";
import { invalidate, useStore } from "./store";
import { monthRange } from "./dates";
import type { Snapshot } from "./types";

const Context = createContext({
  timezone: "Europe/Berlin",
  setTimezone: async (_v: string) => {},
  revision: 0,
  changed: () => {},
});
export function Workspace({ children }: { children: ReactNode }) {
  const [timezone, updateTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Berlin",
  );
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    void SecureStore.getItemAsync("yggdras.mobile.timezone")
      .then((value) => {
        if (value) {
          new Intl.DateTimeFormat("en", { timeZone: value });
          updateTimezone(value);
        }
      })
      .catch(() => {});
  }, []);
  const setTimezone = useCallback(async (value: string) => {
    await SecureStore.setItemAsync("yggdras.mobile.timezone", value);
    updateTimezone(value);
  }, []);
  const value = useMemo(
    () => ({
      timezone,
      setTimezone,
      revision,
      changed: () => {
        // A change anywhere: every planning window is stale; open screens refresh quietly.
        invalidate("planning:");
        setRevision((n) => n + 1);
      },
    }),
    [timezone, revision, setTimezone],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export const useWorkspace = () => useContext(Context);
/** One planning window, from the shared store: shown at once when cached, refreshed quietly. */
export function planningKey(start: string, end: string, timezone: string) {
  return `planning:${start}:${end}:${timezone}`;
}

export function usePlanning(month: string, active: boolean) {
  const { timezone, changed } = useWorkspace();
  const range = monthRange(month);
  const { data, loading, error, refresh } = useStore<Snapshot>(
    planningKey(range.start, range.end, timezone),
    () => api.planning(range.start, range.end, timezone),
    { active, maxAge: 60000, persist: true },
  );
  return { snapshot: data ?? null, error, loading, refresh, changed };
}
