import { formatter, formatDate } from "./dates";
import { Feather } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { DailyLogCard } from "./daily-log-card";
import { TaskList } from "./task-list";
import { duration as span, nowNext } from "./task-views";
import { color, kind, radius, space, text, touchMin, weight } from "./tokens";
import type { Snapshot } from "./types";
import { styles } from "./ui";

/**
 * Today (design pass 2, Manoj 2026-11-29): what is on now or next with the time left, then
 * the day's list, where every line says what it is (Event, Task, All day). Same rows and
 * actions as the Tasks screen's Today view, so the app speaks one language.
 */
export function TodayScreen({
  active,
  openNotes,
}: {
  active: boolean;
  openNotes: () => void;
}) {
  return (
    <TaskList
      active={active}
      fixed="today"
      header={(snapshot, day, timezone) => (
        <Header
          snapshot={snapshot}
          day={day}
          timezone={timezone}
          openNotes={openNotes}
        />
      )}
    />
  );
}

function Header({
  snapshot,
  day,
  timezone,
  openNotes,
}: {
  snapshot: Snapshot | null;
  day: string;
  timezone: string;
  openNotes: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const next = snapshot ? nowNext(snapshot, day, timezone, now) : null;
  const date = formatDate(new Date(now), "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: timezone,
  });
  return (
    <View style={local.wrap}>
      <View>
        <Text accessibilityRole="header" style={styles.title}>
          Today
        </Text>
        <Text style={local.date}>{date}</Text>
      </View>
      <View
        style={local.card}
        accessible
        accessibilityLabel={
          next
            ? `${next.state === "now" ? "Now" : "Next"}: ${next.kind}, ${next.title}, ${
                next.state === "now" ? "ends in" : "starts in"
              } ${span(next.minutes)}`
            : "Nothing else timed today"
        }
      >
        <Feather
          name={
            next ? (next.kind === "event" ? "calendar" : "check-circle") : "sun"
          }
          size={22}
          color={next?.kind === "event" ? kind.event : color.accent}
        />
        <View style={{ flex: 1 }}>
          <Text style={local.label}>
            {next ? (next.state === "now" ? "Now" : "Next") : "Today"}
          </Text>
          <Text style={local.title} numberOfLines={1}>
            {next ? next.title : "Nothing else timed today"}
          </Text>
        </View>
        {next && (
          <Text style={local.left}>
            {next.state === "now"
              ? `${span(next.minutes)} left`
              : `in ${span(next.minutes)}`}
          </Text>
        )}
      </View>
      <DailyLogCard
        day={day}
        timezone={timezone}
        hour={Number(
          formatter("en-GB", {
            timeZone: timezone,
            hour: "2-digit",
            hourCycle: "h23",
          }).format(new Date(now)),
        )}
      />
      <Pressable
        accessibilityRole="button"
        onPress={openNotes}
        style={local.capture}
      >
        <Feather name="edit-3" size={18} color={color.text} />
        <Text style={local.captureText}>Capture a note</Text>
      </Pressable>
    </View>
  );
}

const local = StyleSheet.create({
  wrap: { gap: space(3) },
  date: { ...text.sm, color: color.muted, marginTop: space(1) },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(3),
    paddingHorizontal: space(4),
    minHeight: 64,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: color.glassBorder,
    backgroundColor: color.glass,
  },
  label: { ...text.xs, color: color.muted, fontWeight: weight.medium },
  title: { ...text.base, color: color.text, fontWeight: weight.semibold },
  left: { ...text.sm, color: color.accent, fontVariant: ["tabular-nums"] },
  capture: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space(2),
    minHeight: touchMin,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: color.buttonBorder,
    backgroundColor: color.buttonFill,
  },
  captureText: { ...text.sm, color: color.text, fontWeight: weight.medium },
});
