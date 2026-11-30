import { Feather } from "@expo/vector-icons";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api, type DailyLog } from "./api";
import { color, radius, space, text, touchMin, weight } from "./tokens";

/** From 18:00 the Today page offers Yggdras's log of the day as a card (2026-11-29). */
export const LOG_HOUR = 18;
/** The day whose log Manoj deleted, so it stays gone after the app reopens. */
const HIDDEN = "yggdras.mobile.daily-log-hidden";

export function DailyLogCard({
  day,
  timezone,
  hour,
}: {
  day: string;
  timezone: string;
  hour: number;
}) {
  const [log, setLog] = useState<DailyLog | null>(null);
  const [state, setState] = useState<"open" | "saving" | "saved" | "deleted">(
    "open",
  );
  const [error, setError] = useState("");
  useEffect(() => {
    if (hour < LOG_HOUR) return;
    let live = true;
    void Promise.resolve()
      .then(() => SecureStore.getItemAsync(HIDDEN))
      .catch(() => null)
      .then((hidden) => (hidden === day ? null : api.dailyLog(day, timezone)))
      .then((next) => {
        // Pushed already (here, or on another device): nothing left to offer.
        if (live) setLog(next && !next.pushed ? next : null);
      })
      .catch(() => live && setLog(null));
    return () => {
      live = false;
    };
  }, [day, timezone, hour]);
  if (!log || state === "deleted") return null;
  if (state === "saved")
    return (
      <View style={local.done} accessibilityLiveRegion="polite">
        <Feather name="check" size={16} color={color.success} />
        <Text style={local.doneText}>
          Yggdras's log is in your second brain.
        </Text>
      </View>
    );
  return (
    <View style={local.card}>
      <View style={local.head}>
        <Feather name="book-open" size={18} color={color.accent} />
        <Text style={local.kind}>Yggdras log</Text>
      </View>
      <Text style={local.title}>{log.title}</Text>
      {log.facts.length ? (
        log.facts.slice(0, 5).map((f) => (
          <Text key={f} style={local.fact} numberOfLines={2}>
            · {f}
          </Text>
        ))
      ) : (
        <Text style={local.fact}>{log.summary}</Text>
      )}
      {!!error && <Text style={local.error}>{error}</Text>}
      <View style={local.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={state === "saving"}
          onPress={() => {
            setState("saving");
            setError("");
            void api
              .pushDailyLog(day, timezone)
              .then(() => setState("saved"))
              .catch((e) => {
                setState("open");
                setError(e instanceof Error ? e.message : "Could not save it.");
              });
          }}
          style={[local.button, local.primary]}
        >
          <Feather name="upload-cloud" size={16} color={color.accentInk} />
          <Text style={[local.buttonText, { color: color.accentInk }]}>
            {state === "saving" ? "Saving…" : "Push to brain"}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setState("deleted");
            void Promise.resolve()
              .then(() => SecureStore.setItemAsync(HIDDEN, day))
              .catch(() => undefined);
          }}
          style={local.button}
        >
          <Feather name="trash-2" size={16} color={color.text} />
          <Text style={local.buttonText}>Delete</Text>
        </Pressable>
      </View>
    </View>
  );
}

const local = StyleSheet.create({
  card: {
    gap: space(2),
    padding: space(4),
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: color.accentEdge,
    backgroundColor: color.surfaceLow,
  },
  head: { flexDirection: "row", alignItems: "center", gap: space(2) },
  kind: { ...text.xs, color: color.accent, fontWeight: weight.semibold },
  title: { ...text.base, color: color.text, fontWeight: weight.semibold },
  fact: { ...text.sm, color: color.muted },
  error: { ...text.sm, color: color.danger },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space(2),
    marginTop: space(1),
  },
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(2),
    minHeight: touchMin,
    paddingHorizontal: space(4),
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: color.buttonBorder,
    backgroundColor: color.buttonFill,
  },
  primary: { backgroundColor: color.accent, borderColor: color.accentEdge },
  buttonText: { ...text.sm, color: color.text, fontWeight: weight.medium },
  done: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(2),
    minHeight: space(8),
  },
  doneText: { ...text.sm, color: color.text },
});
