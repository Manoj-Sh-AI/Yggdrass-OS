import { useMemo, useState, type ComponentProps } from "react";
import { Feather } from "@expo/vector-icons";
import {
  Alert,
  Modal,
  NativeModules,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "./api";
import { addDays, dayKey, formatDate, zonedInstant } from "./dates";
import { FolderPicker } from "./folder-picker";
import { asFolder, folderColor } from "./folder-colors";
import { useKeyboardHeight } from "./keyboard";
import { feel } from "./haptics";
import { parseQuick } from "./quick-parse";
import { color, radius, space, text, touchMin, weight } from "./tokens";
import { Button, ErrorText } from "./ui";
import { useWorkspace } from "./workspace";

/** What the quick add holds, handed to the full form by "More details". */
export type Draft = {
  kind: "task" | "event";
  title: string;
  description: string;
  day?: string;
  time?: string;
  minutes: number;
  dueDay?: string;
  dueTime?: string;
  folder: string;
};

const LENGTHS = [15, 30, 45, 60, 90, 120];
type Field = "day" | "time" | "minutes" | "due";

/**
 * Quick add (Manoj, 2026-12-04: the forms "feel very old; look at Google and others").
 * A sheet on the keyboard: write it in one line ("swim tomorrow 7am 45m"), the date, time,
 * length and deadline appear as chips; tap a chip for the phone's own picker, × to undo.
 * "More details" opens the full form with everything filled in.
 */
export function QuickAdd({
  kind: initialKind = "task",
  day: initialDay,
  time: initialTime,
  allowEvent = true,
  onClose,
  onSaved,
  onMore,
}: {
  kind?: "task" | "event";
  day?: string;
  time?: string;
  /** Offer the Task / Event switch (the calendar does; the task list adds tasks only). */
  allowEvent?: boolean;
  onClose: () => void;
  onSaved: () => void;
  onMore: (draft: Draft) => void;
}) {
  const { timezone } = useWorkspace();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const today = dayKey(new Date(), timezone);
  const [kind, setKind] = useState(initialKind);
  const [raw, setRaw] = useState("");
  const [description, setDescription] = useState("");
  const [ignored, setIgnored] = useState<string[]>([]);
  // A value chosen with a picker wins over the words, the words over where the sheet was
  // opened from (a day in the list, an hour in the calendar); null = cleared by the user.
  const [chosen, setChosen] = useState<{
    day?: string | null;
    time?: string | null;
    minutes?: number | null;
    dueDay?: string | null;
    dueTime?: string | null;
  }>({});
  const [folder, setFolder] = useState(asFolder(null));
  const [folders, setFolders] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const parsed = useMemo(
    () => parseQuick(raw, today, ignored),
    [raw, today, ignored],
  );
  const defaults: Partial<Record<keyof typeof chosen, string>> = {
    day: initialDay,
    time: initialTime,
  };
  const pick = <K extends keyof typeof chosen>(key: K) =>
    chosen[key] !== undefined
      ? (chosen[key] ?? undefined)
      : ((parsed[key as keyof typeof parsed] as (typeof chosen)[K]) ??
        defaults[key]);
  const day = pick("day") as string | undefined;
  const time = pick("time") as string | undefined;
  const defaultLength = kind === "event" ? 60 : 30;
  const minutes = (pick("minutes") as number | undefined) ?? defaultLength;
  const dueDay =
    kind === "task" ? (pick("dueDay") as string | undefined) : undefined;
  const dueTime =
    kind === "task" ? (pick("dueTime") as string | undefined) : undefined;
  const title = parsed.title;

  const draft = (): Draft => ({
    kind,
    title,
    description,
    day,
    time,
    minutes,
    dueDay,
    dueTime,
    folder,
  });

  /** The phone's own date or time dialog (Android); a value comes back as text. */
  function openPicker(
    mode: "date" | "time",
    value: Date,
    done: (d: Date) => void,
  ) {
    const native = NativeModules.YggdrasCalls;
    if (Platform.OS !== "android" || !native?.pickDate) {
      Alert.alert("Write it in the line", "For example: tomorrow 7am.");
      return;
    }
    const answer: Promise<string | null> =
      mode === "date"
        ? native.pickDate(
            value.getFullYear(),
            value.getMonth() + 1,
            value.getDate(),
          )
        : native.pickTime(value.getHours(), value.getMinutes());
    void answer.then((text) => {
      if (!text) return;
      const next = new Date(value);
      if (mode === "date") {
        const [y, m, d] = text.split("-").map(Number);
        next.setFullYear(y, m - 1, d);
      } else {
        const [h, min] = text.split(":").map(Number);
        next.setHours(h, min);
      }
      done(next);
    });
  }
  const asDate = (d?: string, t?: string) => {
    const [y, m, dd] = (d || today).split("-").map(Number);
    const [h, min] = (t || "09:00").split(":").map(Number);
    return new Date(y, m - 1, dd, h, min);
  };
  const keyOf = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const clockOf = (d: Date) =>
    `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

  /** × on a chip: words go back to being words; a picked value is cleared. */
  function clear(field: Field) {
    const phrase = parsed.phrases[field];
    const keys =
      field === "due" ? (["dueDay", "dueTime"] as const) : ([field] as const);
    if (keys.some((k) => chosen[k] != null))
      setChosen((c) => ({
        ...c,
        ...Object.fromEntries(keys.map((k) => [k, null])),
      }));
    else if (phrase) setIgnored((all) => [...all, phrase]);
    else
      setChosen((c) => ({
        ...c,
        ...Object.fromEntries(keys.map((k) => [k, null])),
      }));
  }

  const dayLabel = (d: string) =>
    d === today
      ? "Today"
      : d === addDays(today, 1)
        ? "Tomorrow"
        : formatDate(asDate(d), undefined, {
            weekday: "short",
            day: "numeric",
            month: "short",
          });

  async function save() {
    setBusy(true);
    setError("");
    try {
      if (!title) throw new Error("Write what it is first.");
      const startDay = day || today;
      if (kind === "event") {
        const startClock = time || "09:00";
        const start = zonedInstant(startDay, startClock, timezone);
        const end = new Date(Date.parse(start) + minutes * 60000).toISOString();
        await api.plan("event.create", {
          title,
          description,
          start,
          end,
          timezone,
          area: folder,
        });
      } else {
        const saved = (await api.plan("task.create", {
          title,
          // The goal defaults to the title here; the full form asks for it (2026-12-04).
          objective: title,
          description,
          area: folder,
          due_date: dueDay || day || null,
          estimated_minutes: minutes,
          timezone,
          priority: 2,
          effort: "unspecified",
          tags: [],
          goal_id: null,
          project_id: null,
          parent_id: null,
          dependencies: [],
          deadline_at:
            dueDay && dueTime ? zonedInstant(dueDay, dueTime, timezone) : null,
        })) as { id?: string };
        if (saved?.id && time)
          await api.plan("block.create", {
            task_id: saved.id,
            start: `${startDay}T${time}`,
            duration_minutes: minutes,
            timezone,
            reason: "Start time set on the task",
          });
      }
      feel.done();
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={local.fill}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={local.scrim}
        />
        <View
          style={[
            local.sheet,
            {
              paddingBottom:
                space(3) +
                insets.bottom +
                (Platform.OS === "android" ? keyboard : 0),
            },
          ]}
        >
          <View style={local.grabber} />
          {allowEvent && (
            <View accessibilityRole="tablist" style={local.tabs}>
              {(["task", "event"] as const).map((k) => (
                <Pressable
                  key={k}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: kind === k }}
                  onPress={() => setKind(k)}
                  style={[local.tab, kind === k && local.tabOn]}
                >
                  <Text style={[local.tabText, kind === k && local.tabTextOn]}>
                    {k === "task" ? "Task" : "Event"}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
          <TextInput
            autoFocus
            value={raw}
            onChangeText={setRaw}
            accessibilityLabel="Title, date and time"
            placeholder={
              kind === "task"
                ? "Swim tomorrow 7am 45m"
                : "Dinner with Ana fri 19:30 2h"
            }
            placeholderTextColor={color.faint}
            returnKeyType="done"
            onSubmitEditing={() => void save()}
            maxLength={180}
            style={local.title}
          />
          <TextInput
            value={description}
            onChangeText={setDescription}
            accessibilityLabel="Details"
            placeholder="Add details"
            placeholderTextColor={color.faint}
            multiline
            style={local.details}
          />
          <ScrollView
            horizontal
            keyboardShouldPersistTaps="always"
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={local.chips}
          >
            <Chip
              icon="calendar"
              label={day ? dayLabel(day) : "Date"}
              on={!!day}
              onPress={() =>
                openPicker("date", asDate(day), (d) =>
                  setChosen((c) => ({ ...c, day: keyOf(d) })),
                )
              }
              onClear={day ? () => clear("day") : undefined}
            />
            <Chip
              icon="clock"
              label={time || "Time"}
              on={!!time}
              onPress={() =>
                openPicker("time", asDate(day, time), (d) =>
                  setChosen((c) => ({ ...c, time: clockOf(d) })),
                )
              }
              onClear={time ? () => clear("time") : undefined}
            />
            <Chip
              icon="watch"
              label={
                minutes >= 60 && minutes % 60 === 0
                  ? `${minutes / 60} h`
                  : `${minutes} min`
              }
              on={pick("minutes") !== undefined}
              accessibilityHint="Changes the length"
              onPress={() =>
                setChosen((c) => ({
                  ...c,
                  minutes:
                    LENGTHS[(LENGTHS.indexOf(minutes) + 1) % LENGTHS.length] ??
                    LENGTHS[0],
                }))
              }
            />
            {kind === "task" && (
              <Chip
                icon="flag"
                label={
                  dueDay
                    ? `by ${dayLabel(dueDay)}${dueTime ? ` ${dueTime}` : ""}`
                    : "Deadline"
                }
                on={!!dueDay}
                onPress={() =>
                  openPicker("date", asDate(dueDay), (d) => {
                    setChosen((c) => ({ ...c, dueDay: keyOf(d) }));
                    setTimeout(
                      () =>
                        openPicker(
                          "time",
                          asDate(keyOf(d), dueTime || "17:00"),
                          (t) =>
                            setChosen((c) => ({ ...c, dueTime: clockOf(t) })),
                        ),
                      300,
                    );
                  })
                }
                onClear={dueDay ? () => clear("due") : undefined}
              />
            )}
            <Chip
              dot={folderColor(folder)}
              label="Folder"
              on={folders}
              onPress={() => setFolders((v) => !v)}
            />
          </ScrollView>
          {folders && <FolderPicker value={folder} onChange={setFolder} />}
          <ErrorText message={error} />
          <View style={local.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => onMore(draft())}
              style={local.more}
            >
              <Text style={local.moreText}>More details</Text>
            </Pressable>
            <Button
              title={busy ? "Adding…" : "Add"}
              primary
              disabled={busy || !title}
              onPress={() => void save()}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function Chip({
  icon,
  dot,
  label,
  on,
  onPress,
  onClear,
  accessibilityHint,
}: {
  icon?: ComponentProps<typeof Feather>["name"];
  dot?: string;
  label: string;
  on: boolean;
  onPress: () => void;
  onClear?: () => void;
  accessibilityHint?: string;
}) {
  return (
    <View style={[local.chip, on && local.chipOn]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={accessibilityHint}
        onPress={onPress}
        style={local.chipMain}
      >
        {icon && (
          <Feather
            name={icon}
            size={16}
            color={on ? color.text : color.muted}
          />
        )}
        {dot && <View style={[local.dot, { backgroundColor: dot }]} />}
        <Text style={[local.chipText, on && local.chipTextOn]}>{label}</Text>
      </Pressable>
      {onClear && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${label}`}
          onPress={onClear}
          hitSlop={8}
          style={local.clear}
        >
          <Feather name="x" size={14} color={color.muted} />
        </Pressable>
      )}
    </View>
  );
}

const local = StyleSheet.create({
  fill: { flex: 1, justifyContent: "flex-end" },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: color.scrim },
  sheet: {
    backgroundColor: color.surfaceLow,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: 1,
    borderColor: color.glassBorder,
    paddingHorizontal: space(4),
    paddingTop: space(2),
    gap: space(3),
  },
  grabber: {
    alignSelf: "center",
    width: space(9),
    height: space(1),
    borderRadius: radius.full,
    backgroundColor: color.hairline,
  },
  tabs: {
    flexDirection: "row",
    alignSelf: "flex-start",
    borderRadius: radius.full,
    backgroundColor: color.control,
    padding: space(1),
    gap: space(1),
  },
  tab: {
    minHeight: space(9),
    paddingHorizontal: space(4),
    borderRadius: radius.full,
    justifyContent: "center",
  },
  tabOn: { backgroundColor: color.accent },
  tabText: { ...text.sm, fontWeight: weight.medium, color: color.muted },
  tabTextOn: { color: color.accentInk },
  title: {
    ...text.lg,
    fontWeight: weight.medium,
    color: color.text,
    paddingVertical: space(1),
  },
  details: {
    ...text.sm,
    color: color.text,
    paddingVertical: 0,
    maxHeight: space(20),
  },
  chips: { gap: space(2), paddingRight: space(4) },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: space(10),
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: color.controlBorder,
  },
  chipOn: { backgroundColor: color.selected, borderColor: color.accent },
  chipMain: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(1.5),
    paddingHorizontal: space(3),
    minHeight: space(10),
  },
  chipText: { ...text.sm, color: color.muted },
  chipTextOn: { color: color.text, fontWeight: weight.medium },
  clear: {
    paddingRight: space(3),
    minHeight: space(10),
    justifyContent: "center",
  },
  dot: { width: space(2.5), height: space(2.5), borderRadius: radius.full },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  more: { minHeight: touchMin, justifyContent: "center" },
  moreText: { ...text.sm, fontWeight: weight.medium, color: color.muted },
});
