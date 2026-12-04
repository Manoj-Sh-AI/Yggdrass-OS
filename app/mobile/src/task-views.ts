/**
 * The Tasks screen's views (design pass 2, Manoj 2026-11-29; research: Things 3, Apple
 * Reminders, Todoist, Structured): Today, Upcoming, Inbox and Done, with calendar events shown
 * read-only next to tasks so everything to do is in one list. Pure functions: no React.
 */
import {
  addDays,
  dayKey,
  overlapsDay,
  taskDay,
  formatter,
  formatDate,
} from "./dates";
import type { Snapshot, Task, TimedItem } from "./types";

export type View = "today" | "upcoming" | "inbox" | "done";

/** One line in a list: a task (can be ticked) or an event (read-only). */
export type Item =
  | { kind: "task"; key: string; task: Task; at?: string; until?: string }
  | { kind: "event"; key: string; event: TimedItem; at: string; until: string }
  | { kind: "allday"; key: string; title: string; at?: undefined };

export type Section = {
  key: string;
  title: string;
  items: Item[];
  action?: "move-to-today";
};

/** Evening starts at 17:00 (Things' "This Evening"; Manoj chose to keep it, 2026-11-29). */
export const EVENING = 17;

function hourIn(instant: string, timezone: string) {
  return Number(
    formatter("en-GB", {
      timeZone: timezone,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(new Date(instant)),
  );
}

function byTime(a: Item, b: Item) {
  return (a.at || "").localeCompare(b.at || "") || a.key.localeCompare(b.key);
}

/** Events and timed task blocks on a day, as list items. */
function timedOn(snapshot: Snapshot, day: string, timezone: string): Item[] {
  const open = new Map(
    snapshot.tasks.filter((t) => !t.done).map((t) => [t.id, t]),
  );
  const events: Item[] = snapshot.events
    .filter((e) => overlapsDay(e, day, timezone))
    .map((e) => ({
      kind: "event",
      key: `e:${e.id}`,
      event: e,
      at: e.starts_at,
      until: e.ends_at,
    }));
  const blocks: Item[] = snapshot.blocks
    .filter((b) => open.has(b.task_id) && overlapsDay(b, day, timezone))
    .map((b) => ({
      kind: "task",
      key: `b:${b.id}`,
      task: open.get(b.task_id)!,
      at: b.starts_at,
      until: b.ends_at,
    }));
  return [...events, ...blocks].sort(byTime);
}

function due(task: Task, timezone: string) {
  return taskDay(task, timezone);
}

export function today(
  snapshot: Snapshot,
  day: string,
  timezone: string,
  now = Date.now(),
): Section[] {
  const open = snapshot.tasks.filter((t) => !t.done && t.state !== "skipped");
  // Once its time has passed an item leaves Today (Manoj, 2026-11-29); the Calendar keeps it,
  // yellow until he answers Completed or Not done.
  const timed = timedOn(snapshot, day, timezone).filter(
    (i) => !(i.kind !== "allday" && i.until && Date.parse(i.until) <= now),
  );
  const timedTasks = new Set(
    timed
      .filter((i) => i.kind === "task")
      .map((i) => (i as { task: Task }).task.id),
  );
  const overdue = open
    .filter((t) => {
      const d = due(t, timezone);
      return d !== null && d < day;
    })
    .map((t): Item => ({ kind: "task", key: `t:${t.id}`, task: t }));
  const untimed = open
    .filter((t) => due(t, timezone) === day && !timedTasks.has(t.id))
    .map((t): Item => ({ kind: "task", key: `t:${t.id}`, task: t }))
    .sort(
      (a, b) =>
        (a as { task: Task }).task.priority -
        (b as { task: Task }).task.priority,
    );
  const evening = (i: Item) =>
    !!i.at &&
    hourIn(i.at, timezone) >= EVENING &&
    dayKey(new Date(i.at), timezone) === day;
  const allDay = (snapshot.date_items || [])
    .filter((i) => i.starts_on <= day && i.ends_before > day)
    .map((i): Item => ({ kind: "allday", key: `d:${i.id}`, title: i.title }));
  return [
    { key: "allday", title: "All day", items: allDay },
    {
      key: "overdue",
      title: "Overdue",
      items: overdue,
      action: "move-to-today" as const,
    },
    {
      key: "schedule",
      title: "Schedule",
      items: timed.filter((i) => !evening(i)),
    },
    { key: "tasks", title: "Tasks", items: untimed },
    { key: "evening", title: "This evening", items: timed.filter(evening) },
  ].filter((s) => s.items.length > 0);
}

/** One section per day for the next 7 days, then one per week, up to `days` ahead. */
export function upcoming(
  snapshot: Snapshot,
  day: string,
  timezone: string,
  days = 60,
): Section[] {
  const open = snapshot.tasks.filter((t) => !t.done && t.state !== "skipped");
  const sections: Section[] = [];
  const itemsOn = (d: string): Item[] => {
    const timed = timedOn(snapshot, d, timezone);
    const timedTasks = new Set(
      timed
        .filter((i) => i.kind === "task")
        .map((i) => (i as { task: Task }).task.id),
    );
    const dated = open
      .filter((t) => due(t, timezone) === d && !timedTasks.has(t.id))
      .map((t): Item => ({ kind: "task", key: `t:${t.id}:${d}`, task: t }));
    return [...timed, ...dated];
  };
  // One section per day for a week; a run of empty days becomes one quiet line
  // ("Tomorrow – Saturday 5 Dec"), so free time reads as free, not as a wall of headers.
  let run: string[] = [];
  const flush = () => {
    if (!run.length) return;
    const title =
      run.length === 1
        ? dayTitle(run[0], day)
        : `${dayTitle(run[0], day)} – ${dayTitle(run[run.length - 1], day)}`;
    sections.push({ key: run[0], title, items: [] });
    run = [];
  };
  for (let i = 1; i <= 7; i++) {
    const d = addDays(day, i);
    const items = itemsOn(d);
    if (!items.length) {
      run.push(d);
      continue;
    }
    flush();
    sections.push({ key: d, title: dayTitle(d, day), items });
  }
  flush();
  for (let start = 8; start <= days; start += 7) {
    const first = addDays(day, start);
    const items: Item[] = [];
    for (let i = 0; i < 7 && start + i <= days; i++)
      items.push(...itemsOn(addDays(day, start + i)));
    if (items.length)
      sections.push({
        key: first,
        title: `Week of ${shortDate(first)}`,
        items,
      });
  }
  return sections;
}

export function inbox(snapshot: Snapshot): Section[] {
  const items = snapshot.tasks
    .filter(
      (t) => !t.done && t.state !== "skipped" && !t.due_date && !t.deadline_at,
    )
    .map((t): Item => ({ kind: "task", key: `t:${t.id}`, task: t }));
  return items.length ? [{ key: "inbox", title: "No date", items }] : [];
}

/**
 * Done (Manoj, 2026-12-04): finished tasks and events that have ended, newest first, under
 * the day they finished ("Today", "Yesterday", then the date).
 */
export function done(
  snapshot: Snapshot,
  day: string = dayKey(new Date(), "Europe/Berlin"),
  timezone = "Europe/Berlin",
  now = Date.now(),
): Section[] {
  const finished: { at: number; item: Item }[] = [
    ...snapshot.tasks
      .filter((t) => t.done)
      .map((t) => ({
        at: t.completed_at ? Date.parse(t.completed_at) : 0,
        item: { kind: "task", key: `t:${t.id}`, task: t } as Item,
      })),
    ...(snapshot.events || [])
      .filter((e) => Date.parse(e.ends_at) <= now)
      .map((e) => ({
        at: Date.parse(e.ends_at),
        item: {
          kind: "event",
          key: `e:${e.id}`,
          event: e,
          at: e.starts_at,
          until: e.ends_at,
        } as Item,
      })),
  ].sort((a, b) => b.at - a.at);
  const yesterday = addDays(day, -1);
  const sections: Section[] = [];
  for (const { at, item } of finished) {
    const key = at ? dayKey(new Date(at), timezone) : "earlier";
    const title =
      key === "earlier"
        ? "Earlier"
        : key === day
          ? "Today"
          : key === yesterday
            ? "Yesterday"
            : dayTitle(key, "");
    const last = sections[sections.length - 1];
    if (last && last.key === key) last.items.push(item);
    else sections.push({ key, title, items: [item] });
  }
  return sections;
}

export function sections(
  view: View,
  snapshot: Snapshot,
  day: string,
  timezone: string,
  now = Date.now(),
) {
  if (view === "today") return today(snapshot, day, timezone, now);
  if (view === "upcoming") return upcoming(snapshot, day, timezone);
  if (view === "inbox") return inbox(snapshot);
  return done(snapshot, day, timezone, now);
}

/** "Tomorrow", then "Wednesday, 2 Dec". */
export function dayTitle(d: string, from: string) {
  if (d === addDays(from, 1)) return "Tomorrow";
  return formatDate(new Date(`${d}T12:00:00`), "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "short",
  });
}

function shortDate(d: string) {
  return formatDate(new Date(`${d}T12:00:00`), "en-GB", {
    day: "numeric",
    month: "short",
  });
}

/** Priority 1 High, 2 Medium, 3 Low (planning_models), as a word for labels. */
export const PRIORITY = { 1: "High", 2: "Medium", 3: "Low" } as Record<
  number,
  string
>;

/**
 * What is happening now, or next, today: the Today page's first line. Time remaining, not
 * just clock times (ADHD research: time awareness). Events and timed tasks both count.
 */
export function nowNext(
  snapshot: Snapshot,
  day: string,
  timezone: string,
  now: number,
): {
  state: "now" | "next";
  title: string;
  kind: "event" | "task";
  minutes: number;
} | null {
  const timed = timedOn(snapshot, day, timezone);
  const span = (i: Item) =>
    i.kind === "allday" || !i.at || !i.until
      ? null
      : [Date.parse(i.at), Date.parse(i.until)];
  const current = timed.find((i) => {
    const s = span(i);
    return !!s && s[0] <= now && s[1] > now;
  });
  const pick = current || timed.find((i) => (span(i)?.[0] ?? 0) > now);
  if (!pick || pick.kind === "allday") return null;
  const [start, end] = span(pick)!;
  return {
    state: current ? "now" : "next",
    title: pick.kind === "event" ? pick.event.title : pick.task.title,
    kind: pick.kind,
    minutes: Math.round(((current ? end : start) - now) / 60000),
  };
}

/** "25 min", "2 h 10 min". */
export function duration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
