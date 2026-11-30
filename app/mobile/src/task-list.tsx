import { Feather } from "@expo/vector-icons";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Animated,
  PanResponder,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { api } from "./api";
import { addDays, clock, dayKey, formatDate } from "./dates";
import { TaskDetails, TaskEditor } from "./tasks";
import {
  type Item,
  PRIORITY,
  type Section,
  type View as Mode,
  sections,
} from "./task-views";
import {
  color,
  duration,
  radius,
  space,
  stroke,
  text,
  touchMin,
  weight,
} from "./tokens";
import type { Snapshot, Task } from "./types";
import { asFolder, folderColor } from "./folder-colors";
import { ErrorText, Loading, Sheet, styles } from "./ui";
import { useWorkspace } from "./workspace";

/**
 * Tasks (design pass 2, Manoj 2026-11-29): Today · Upcoming · Inbox · Done, the Things 3 /
 * Todoist way, with calendar events read-only in the same list. A task is ticked with its
 * circle or a swipe right; a swipe left reschedules. Every target is 48dp.
 */
const VIEWS: { key: Mode; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "upcoming", label: "Upcoming" },
  { key: "inbox", label: "Inbox" },
  { key: "done", label: "Done" },
];
const EMPTY: Record<Mode, string> = {
  today:
    "Nothing left for today. Enjoy the space, or add one small thing below.",
  upcoming: "Nothing planned for the coming weeks.",
  inbox: "No tasks without a date.",
  done: "Nothing completed yet.",
};
/** A completed row stays visible this long, with Undo, before it moves to Done. */
const LINGER = 2000;
const PRIORITY_COLOR: Record<number, string> = {
  1: color.danger,
  2: color.warning,
  3: color.info,
};

/** Planning data from yesterday to 60 days ahead (the API allows at most 63): Upcoming must not stop at the month end. */
function useWindow(active: boolean) {
  const { timezone, revision, changed } = useWorkspace();
  const day = dayKey(new Date(), timezone);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!active) return;
    let live = true;
    setLoading(true);
    api
      .planning(addDays(day, -1), addDays(day, 60), timezone)
      .then((s) => live && (setSnapshot(s), setError("")))
      .catch(
        (e) =>
          live &&
          setError(e instanceof Error ? e.message : "Could not load tasks."),
      )
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [active, day, timezone, revision]);
  return { snapshot, error, loading, changed, day, timezone };
}

export function TaskList({
  active,
  fixed,
  header,
}: {
  active: boolean;
  /** Show one view only, without the segments (the Today page uses "today"). */
  fixed?: Mode;
  /** Replaces the "Tasks" title; gets the loaded data (the Today page's Now/Next card). */
  header?: (
    snapshot: Snapshot | null,
    day: string,
    timezone: string,
  ) => ReactNode;
}) {
  const { snapshot, error, loading, changed, day, timezone } =
    useWindow(active);
  const [picked, setMode] = useState<Mode>("today");
  const mode = fixed || picked;
  const [selected, setSelected] = useState<Task | null>(null);
  const [editing, setEditing] = useState<Task | null | "new">(null);
  const [moving, setMoving] = useState<Task | null>(null);
  const [ticked, setTicked] = useState<Record<string, true>>({});
  const [toast, setToast] = useState<{
    text: string;
    undo?: () => void;
  } | null>(null);
  const [failure, setFailure] = useState("");
  const now = Date.now();

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const complete = useCallback(
    async (task: Task) => {
      setTicked((t) => ({ ...t, [task.id]: true }));
      try {
        const out = await api.plan(
          "task.execute",
          { action: "complete" },
          task.id,
          task.version,
        );
        const version =
          (out as { version?: number })?.version ?? task.version + 1;
        setToast({
          text: `Completed ${task.title}`,
          undo: () =>
            void api
              .plan("task.execute", { action: "reopen" }, task.id, version)
              .then(changed)
              .catch((e) => setFailure(e.message)),
        });
        setTimeout(() => {
          setTicked((t) => {
            const { [task.id]: _, ...rest } = t;
            return rest;
          });
          changed();
        }, LINGER);
      } catch (e) {
        setTicked((t) => {
          const { [task.id]: _, ...rest } = t;
          return rest;
        });
        setFailure(
          e instanceof Error ? e.message : "Could not complete the task.",
        );
      }
    },
    [changed],
  );

  const reschedule = async (task: Task, due: string | null) => {
    setMoving(null);
    try {
      await api.plan(
        "task.update",
        { ...editable(task), due_date: due },
        task.id,
        task.version,
      );
      changed();
      setToast({
        text: due
          ? `Moved to ${due === day ? "today" : due}`
          : "Moved to Inbox",
      });
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Could not move the task.");
    }
  };

  const list: Section[] = snapshot
    ? sections(mode, snapshot, day, timezone)
    : [];
  const count = (m: Mode) =>
    (snapshot ? sections(m, snapshot, day, timezone) : []).reduce(
      (n, s) => n + s.items.filter((i) => i.kind === "task").length,
      0,
    );

  return (
    <View style={styles.screen}>
      <View style={local.header}>
        {header ? (
          header(snapshot, day, timezone)
        ) : (
          <Text accessibilityRole="header" style={styles.title}>
            Tasks
          </Text>
        )}
        {!fixed && (
          <View style={local.segments} accessibilityRole="tablist">
            {VIEWS.map((v) => {
              const on = mode === v.key;
              const n = v.key === "done" ? 0 : count(v.key);
              return (
                <Pressable
                  key={v.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={n ? `${v.label}, ${n} tasks` : v.label}
                  onPress={() => setMode(v.key)}
                  style={[local.segment, on && local.segmentOn]}
                >
                  <Text style={[local.segmentText, on && local.segmentTextOn]}>
                    {v.label}
                  </Text>
                  {n > 0 && <Text style={local.segmentCount}>{n}</Text>}
                </Pressable>
              );
            })}
          </View>
        )}
        <ErrorText message={error || failure} />
      </View>
      {loading && !snapshot ? (
        <Loading />
      ) : (
        <SectionList
          style={{ flex: 1 }}
          sections={list.map((s) => ({ ...s, data: s.items }))}
          keyExtractor={(i) => i.key}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={local.listContent}
          renderSectionHeader={({ section }) => (
            <View style={local.sectionHeader}>
              <Text accessibilityRole="header" style={local.sectionTitle}>
                {section.title}
              </Text>
              {section.action === "move-to-today" && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    section.items.forEach(
                      (i) => i.kind === "task" && void reschedule(i.task, day),
                    )
                  }
                  style={local.quiet}
                >
                  <Text style={local.quietText}>Move to today</Text>
                </Pressable>
              )}
            </View>
          )}
          renderSectionFooter={({ section }) =>
            section.items.length === 0 ? (
              <Text style={local.free}>Nothing planned</Text>
            ) : null
          }
          renderItem={({ item }) => (
            <Row
              item={item}
              timezone={timezone}
              now={now}
              ticked={item.kind === "task" && !!ticked[item.task.id]}
              day={day}
              onTick={complete}
              onReopen={(task) =>
                void api
                  .plan(
                    "task.execute",
                    { action: "reopen" },
                    task.id,
                    task.version,
                  )
                  .then(
                    () => (
                      changed(),
                      setToast({ text: `Reopened ${task.title}` })
                    ),
                  )
                  .catch((e) => setFailure(e.message))
              }
              onOpen={setSelected}
              onMove={setMoving}
            />
          )}
          ListEmptyComponent={
            <View style={local.empty}>
              <Feather
                name={mode === "done" ? "check-circle" : "sun"}
                size={28}
                color={color.muted}
              />
              <Text style={local.emptyText}>{EMPTY[mode]}</Text>
            </View>
          }
        />
      )}
      {mode !== "done" && (
        <QuickAdd
          due={
            mode === "today"
              ? day
              : mode === "upcoming"
                ? addDays(day, 1)
                : null
          }
          timezone={timezone}
          onAdded={(title) => (changed(), setToast({ text: `Added ${title}` }))}
          onError={setFailure}
        />
      )}
      {toast && (
        <View style={local.toast} accessibilityLiveRegion="polite">
          <Text style={local.toastText} numberOfLines={1}>
            {toast.text}
          </Text>
          {toast.undo && (
            <Pressable
              accessibilityRole="button"
              onPress={() => (toast.undo!(), setToast(null))}
              style={local.quiet}
            >
              <Text style={[local.quietText, { color: color.accent }]}>
                Undo
              </Text>
            </Pressable>
          )}
        </View>
      )}
      <Sheet visible={!!moving} title="Move to" onClose={() => setMoving(null)}>
        {moving &&
          [
            { label: "Today", icon: "sun" as const, due: day },
            {
              label: "Tomorrow",
              icon: "sunrise" as const,
              due: addDays(day, 1),
            },
            {
              label: "Next week",
              icon: "calendar" as const,
              due: addDays(day, 7),
            },
            { label: "No date (Inbox)", icon: "inbox" as const, due: null },
          ].map((o) => (
            <Pressable
              key={o.label}
              accessibilityRole="button"
              onPress={() => void reschedule(moving, o.due)}
              style={local.option}
            >
              <Feather name={o.icon} size={20} color={color.text} />
              <Text style={local.optionText}>{o.label}</Text>
            </Pressable>
          ))}
      </Sheet>
      {editing && (
        <TaskEditor
          task={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={changed}
        />
      )}
      {selected && snapshot && (
        <TaskDetails
          task={selected}
          snapshot={snapshot}
          onClose={() => setSelected(null)}
          onChanged={changed}
        />
      )}
    </View>
  );
}

/** The fields task.update needs, from a task as read. */
function editable(t: Task) {
  return {
    title: t.title,
    objective: t.objective,
    description: t.description,
    area: t.area,
    due_date: t.due_date,
    estimated_minutes: t.estimated_minutes,
    timezone: t.timezone,
    priority: t.priority,
    effort: t.effort,
    tags: t.tags,
    goal_id: t.goal_id,
    project_id: t.project_id,
    parent_id: t.parent_id,
    dependencies: t.dependencies || [],
    deadline_at: t.deadline_at,
  };
}

function Row({
  item,
  timezone,
  now,
  ticked,
  day,
  onTick,
  onReopen,
  onOpen,
  onMove,
}: {
  item: Item;
  day: string;
  timezone: string;
  now: number;
  ticked: boolean;
  onTick: (t: Task) => void;
  onReopen: (t: Task) => void;
  onOpen: (t: Task) => void;
  onMove: (t: Task) => void;
}) {
  const x = useRef(new Animated.Value(0)).current;
  const task = item.kind === "task" ? item.task : null;
  const swipe = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        !!task && Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderMove: (_, g) =>
        x.setValue(Math.max(-120, Math.min(120, g.dx))),
      onPanResponderRelease: (_, g) => {
        Animated.timing(x, {
          toValue: 0,
          duration: duration.short,
          useNativeDriver: true,
        }).start();
        if (!task) return;
        if (g.dx > 80) onTick(task);
        else if (g.dx < -80) onMove(task);
      },
      onPanResponderTerminate: () =>
        Animated.timing(x, {
          toValue: 0,
          duration: duration.short,
          useNativeDriver: true,
        }).start(),
    }),
  ).current;

  if (item.kind === "allday") {
    return (
      <View
        style={local.row}
        accessible
        accessibilityLabel={`All day, ${item.title}`}
      >
        <View style={local.slot}>
          <Feather name="sun" size={20} color={color.muted} />
        </View>
        <View style={local.body}>
          <Text style={local.title} numberOfLines={2}>
            {item.title}
          </Text>
          <Text style={local.detail}>All day</Text>
        </View>
      </View>
    );
  }
  if (item.kind === "event") {
    const past = Date.parse(item.until) < now;
    const span = `${clock(item.at, timezone)}–${clock(item.until, timezone)}`;
    return (
      <View
        style={local.row}
        accessible
        accessibilityLabel={`Event, ${item.event.title}, ${span}${past ? ", over" : ""}`}
      >
        <Stripe folder={item.event.area} />
        <View style={local.slot}>
          <Feather name="calendar" size={20} color={color.muted} />
        </View>
        <View style={local.body}>
          {/* A past event keeps its solid card (legible on any scenery); only the text quiets. */}
          <Text
            style={[local.title, past && { color: color.muted }]}
            numberOfLines={2}
          >
            {item.event.title}
          </Text>
          <Text style={local.detail}>
            {span} · {past ? "Ended" : "Event"}
          </Text>
        </View>
      </View>
    );
  }

  const t = item.task;
  const details: string[] = [];
  if (item.at)
    details.push(`${clock(item.at, timezone)}–${clock(item.until!, timezone)}`);
  // The date only when it isn't today, in words ("due Fri 27 Nov").
  if (t.due_date && !item.at && t.due_date !== day)
    details.push(`due ${shortDay(t.due_date)}`);
  if (t.state === "in_progress" || t.state === "paused")
    details.push(
      `${t.state === "paused" ? "paused" : "in progress"} · ${t.progress}%`,
    );
  if (t.estimated_minutes) details.push(`${t.estimated_minutes} min`);
  // Done tasks show a filled, muted circle and a struck title; tapping it reopens the task.
  const checked = ticked || t.done;
  const ring = t.done ? color.muted : PRIORITY_COLOR[t.priority] || color.muted;
  return (
    <Animated.View
      style={{ transform: [{ translateX: x }] }}
      {...swipe.panHandlers}
    >
      <Pressable
        onPress={() => onOpen(t)}
        accessibilityRole="button"
        accessibilityLabel={`Task, ${t.title}, ${PRIORITY[t.priority] || ""} priority. ${details.join(", ")}`}
        accessibilityHint="Opens the task. Swipe right to complete, left to move it."
        style={[local.row, ticked && !t.done && { opacity: 0.8 }]}
      >
        <Stripe folder={t.area} />
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked }}
          accessibilityLabel={
            t.done ? `Reopen ${t.title}` : `Complete ${t.title}`
          }
          onPress={() => (t.done ? onReopen(t) : !ticked && onTick(t))}
          hitSlop={8}
          style={local.slot}
        >
          <View
            style={[
              local.circle,
              { borderColor: ring },
              checked && { backgroundColor: ring },
            ]}
          >
            {checked && (
              <Feather name="check" size={14} color={color.accentInk} />
            )}
            {!checked && t.state === "in_progress" && (
              <Feather name="play" size={10} color={ring} />
            )}
            {!checked && t.state === "paused" && (
              <Feather name="pause" size={10} color={ring} />
            )}
          </View>
        </Pressable>
        <View style={local.body}>
          <Text
            style={[local.title, checked && local.struck]}
            numberOfLines={2}
          >
            {t.title}
          </Text>
          {details.length > 0 && (
            <Text style={local.detail}>{details.join(" · ")}</Text>
          )}
        </View>
        <Feather name="chevron-right" size={18} color={color.muted} />
      </Pressable>
    </Animated.View>
  );
}

function QuickAdd({
  due,
  timezone,
  onAdded,
  onError,
}: {
  due: string | null;
  timezone: string;
  onAdded: (title: string) => void;
  onError: (message: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    const name = title.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      await api.plan("task.create", {
        title: name,
        objective: name,
        description: "",
        area: "cross",
        due_date: due,
        estimated_minutes: 30,
        timezone,
        priority: 2,
        effort: "unspecified",
        tags: [],
        goal_id: null,
        project_id: null,
        parent_id: null,
        dependencies: [],
        deadline_at: null,
      });
      setTitle("");
      onAdded(name);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not add the task.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={local.quickAdd}>
      <Feather name="plus" size={20} color={color.muted} />
      <TextInput
        value={title}
        onChangeText={setTitle}
        onSubmitEditing={() => void add()}
        blurOnSubmit={false}
        returnKeyType="done"
        placeholder={due ? "New task" : "New task, no date"}
        placeholderTextColor={color.faint}
        accessibilityLabel="New task"
        style={local.quickInput}
      />
    </View>
  );
}

const local = StyleSheet.create({
  header: { paddingHorizontal: space(4), paddingTop: space(5), gap: space(3) },
  segments: {
    flexDirection: "row",
    padding: space(1),
    gap: space(1),
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: color.glassBorder,
    backgroundColor: color.glass,
  },
  segment: {
    flex: 1,
    minHeight: touchMin - space(2),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space(1),
    borderRadius: radius.lg,
  },
  segmentOn: { backgroundColor: color.selected },
  segmentText: { ...text.sm, color: color.muted, fontWeight: weight.medium },
  segmentTextOn: { color: color.text },
  segmentCount: {
    ...text.xs,
    color: color.muted,
    fontVariant: ["tabular-nums"],
  },
  listContent: {
    paddingHorizontal: space(4),
    paddingBottom: space(6),
    gap: space(1),
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: space(5),
    marginBottom: space(1),
    minHeight: touchMin - space(4),
  },
  free: { ...text.sm, color: color.muted, paddingBottom: space(1) },
  sectionTitle: { ...text.sm, color: color.muted, fontWeight: weight.semibold },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 56,
    gap: space(1),
    paddingRight: space(2),
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: color.glassBorder,
    backgroundColor: color.glass,
  },
  stripe: {
    position: "absolute",
    left: 0,
    top: space(3),
    bottom: space(3),
    width: stroke * 2,
    borderRadius: radius.full,
  },
  slot: {
    width: touchMin,
    height: touchMin,
    alignItems: "center",
    justifyContent: "center",
  },
  circle: {
    width: 22,
    height: 22,
    borderRadius: radius.full,
    borderWidth: stroke,
    alignItems: "center",
    justifyContent: "center",
  },
  body: { flex: 1, paddingVertical: space(2), gap: 2 },
  title: { ...text.base, color: color.text },
  struck: { textDecorationLine: "line-through", color: color.muted },
  detail: { ...text.xs, color: color.muted, fontVariant: ["tabular-nums"] },
  quiet: {
    minHeight: touchMin,
    justifyContent: "center",
    paddingHorizontal: space(2),
  },
  quietText: { ...text.sm, color: color.muted, fontWeight: weight.medium },
  empty: {
    alignItems: "center",
    gap: space(3),
    paddingVertical: space(16),
    paddingHorizontal: space(8),
  },
  emptyText: { ...text.base, color: color.muted, textAlign: "center" },
  quickAdd: {
    marginHorizontal: space(4),
    marginBottom: space(3),
    flexDirection: "row",
    alignItems: "center",
    gap: space(2),
    paddingHorizontal: space(4),
    minHeight: 52,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: color.glassBorder,
    backgroundColor: color.surfaceLow,
  },
  quickInput: { flex: 1, ...text.base, color: color.text, minHeight: touchMin },
  toast: {
    position: "absolute",
    left: space(4),
    right: space(4),
    bottom: space(18),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: space(4),
    borderRadius: radius.xl,
    backgroundColor: color.surfaceLow,
    borderWidth: 1,
    borderColor: color.glassBorder,
  },
  toastText: { ...text.sm, color: color.text, flex: 1 },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(3),
    minHeight: 56,
    paddingHorizontal: space(4),
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: color.glassBorder,
    backgroundColor: color.glass,
  },
  optionText: { ...text.base, color: color.text },
});

function shortDay(d: string) {
  return formatDate(new Date(`${d}T12:00:00`), "en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/** The folder's colour as a thin bar at the row's left edge (the graph's colour). */
function Stripe({ folder }: { folder?: string | null }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[local.stripe, { backgroundColor: folderColor(asFolder(folder)) }]}
    />
  );
}
