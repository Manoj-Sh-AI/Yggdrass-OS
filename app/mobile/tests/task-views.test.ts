import {
  done,
  duration,
  inbox,
  nowNext,
  today,
  upcoming,
} from "../src/task-views";
import type { Snapshot, Task, TimedItem } from "../src/types";

const TZ = "Europe/Berlin";
const DAY = "2026-11-29";

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    objective: "o",
    description: "",
    area: "work",
    due_date: null,
    deadline_at: null,
    timezone: TZ,
    state: "todo",
    progress: 0,
    version: 1,
    done: false,
    estimated_minutes: 30,
    actual_seconds: 0,
    priority: 2,
    effort: "unspecified",
    tags: [],
    goal_id: null,
    project_id: null,
    parent_id: null,
    ...extra,
  };
}
function event(id: string, start: string, end: string): TimedItem {
  return {
    id,
    title: id,
    description: "",
    starts_at: start,
    ends_at: end,
    timezone: TZ,
    version: 1,
  } as TimedItem;
}
function snapshot(parts: Partial<Snapshot>): Snapshot {
  return {
    tasks: [],
    events: [],
    date_items: [],
    availability: [],
    blocks: [],
    sessions: [],
    goals: [],
    routines: [],
    ...parts,
  } as unknown as Snapshot;
}

it("Today puts overdue first, then the schedule (events and timed tasks), tasks, this evening", () => {
  const s = snapshot({
    tasks: [
      task("late", { due_date: "2026-11-27" }),
      task("today", { due_date: DAY, priority: 3 }),
      task("urgent", { due_date: DAY, priority: 1 }),
      task("timed", { due_date: DAY }),
      task("someday"),
      task("finished", { due_date: DAY, done: true, state: "completed" }),
    ],
    events: [
      event("swim", "2026-11-29T08:30:00Z", "2026-11-29T09:15:00Z"), // 09:30 Berlin
      event("cloud", "2026-11-29T17:00:00Z", "2026-11-29T18:00:00Z"), // 18:00 Berlin
    ],
    blocks: [
      {
        id: "b1",
        task_id: "timed",
        starts_at: "2026-11-29T10:00:00Z",
        ends_at: "2026-11-29T11:00:00Z",
        version: 1,
      },
    ],
  });
  const morning = Date.parse("2026-11-29T05:00:00Z");
  const sections = today(s, DAY, TZ, morning);
  // Once its time has passed, an item leaves Today (Manoj, 2026-11-29).
  const later = today(s, DAY, TZ, Date.parse("2026-11-29T09:30:00Z"));
  expect(
    later
      .find((x) => x.key === "schedule")!
      .items.map((i) => (i.kind === "event" ? i.event.id : "task")),
  ).toEqual(["task"]);
  expect(sections.map((x) => x.key)).toEqual([
    "overdue",
    "schedule",
    "tasks",
    "evening",
  ]);
  const titles = (k: string) =>
    sections
      .find((x) => x.key === k)!
      .items.map((i) =>
        i.kind === "task"
          ? i.task.id
          : i.kind === "event"
            ? i.event.id
            : i.title,
      );
  expect(titles("overdue")).toEqual(["late"]);
  expect(titles("schedule")).toEqual(["swim", "timed"]); // in time order, events and tasks mixed
  expect(titles("tasks")).toEqual(["urgent", "today"]); // high priority first; timed task not repeated
  expect(titles("evening")).toEqual(["cloud"]);
  expect(sections[0].action).toBe("move-to-today");
});

it("Upcoming has a section per day for a week, then weeks; Inbox holds undated; Done the finished", () => {
  const s = snapshot({
    tasks: [
      task("tomorrow", { due_date: "2026-11-30" }),
      task("later", { due_date: "2026-12-20" }),
      task("undated"),
      task("finished", { done: true, state: "completed", version: 5 }),
    ],
    events: [event("dentist", "2026-12-02T09:00:00Z", "2026-12-02T10:00:00Z")],
  });
  const up = upcoming(s, DAY, TZ);
  expect(up[0].title).toBe("Tomorrow");
  expect(up.map((x) => x.title)).toEqual([
    "Tomorrow",
    "Tuesday 1 Dec",
    "Wednesday 2 Dec",
    "Thursday 3 Dec – Sunday 6 Dec", // empty days merged into one line
    "Week of 14 Dec",
  ]);
  expect(up[0].items.map((i) => (i.kind === "task" ? i.task.id : ""))).toEqual([
    "tomorrow",
  ]);
  expect(up.find((x) => x.items.some((i) => i.kind === "event"))!.key).toBe(
    "2026-12-02",
  );

  expect(
    inbox(s)[0].items.map((i) => (i.kind === "task" ? i.task.id : "")),
  ).toEqual(["undated"]);
  // Done also lists ended events now (2026-12-04); this checks the finished task.
  expect(
    done(s)
      .flatMap((x) => x.items)
      .filter((i) => i.kind === "task")
      .map((i) => (i.kind === "task" ? i.task.id : "")),
  ).toEqual(["finished"]);
});

it("Now/Next says what is on and how long is left, or what is next and when", () => {
  const s = snapshot({
    events: [event("swim", "2026-11-29T08:30:00Z", "2026-11-29T09:15:00Z")],
    date_items: [
      {
        id: "h",
        title: "Holiday",
        description: "",
        starts_on: DAY,
        ends_before: "2026-11-30",
        kind: "holiday",
        version: 1,
      },
    ],
  } as Partial<Snapshot>);
  expect(nowNext(s, DAY, TZ, Date.parse("2026-11-29T06:00:00Z"))).toEqual({
    state: "next",
    title: "swim",
    kind: "event",
    minutes: 150,
  });
  expect(nowNext(s, DAY, TZ, Date.parse("2026-11-29T08:50:00Z"))).toEqual({
    state: "now",
    title: "swim",
    kind: "event",
    minutes: 25,
  });
  expect(nowNext(s, DAY, TZ, Date.parse("2026-11-29T10:00:00Z"))).toBeNull();
  expect(
    today(s, DAY, TZ, Date.parse("2026-11-29T06:00:00Z"))[0],
  ).toMatchObject({
    key: "allday",
    items: [{ kind: "allday", title: "Holiday" }],
  });
  expect([duration(25), duration(150), duration(120)]).toEqual([
    "25 min",
    "2 h 30 min",
    "2 h",
  ]);
});

// Manoj, 2026-12-04: Done shows what was finished most recently first, tasks and ended
// events together, under the day they finished.
test("Done lists the latest finished first, tasks and events, by day", () => {
  const { done } = require("../src/task-views");
  const now = Date.parse("2026-12-04T18:00:00Z");
  const task = (id: string, at: string) => ({
    id,
    title: id,
    objective: "",
    state: "completed",
    progress: 100,
    actual_seconds: 0,
    estimated_minutes: 30,
    version: 1,
    description: "",
    due_date: null,
    done: true,
    completed_at: at,
  });
  const snapshot = {
    tasks: [
      task("old", "2026-12-03T09:00:00Z"),
      task("new", "2026-12-04T16:00:00Z"),
      { ...task("open", "2026-12-04T17:00:00Z"), done: false },
    ],
    events: [
      {
        id: "ev",
        title: "ev",
        description: "",
        starts_at: "2026-12-04T15:00:00Z",
        ends_at: "2026-12-04T16:30:00Z",
        timezone: "Europe/Berlin",
        version: 1,
      },
      {
        id: "later",
        title: "later",
        description: "",
        starts_at: "2026-12-04T19:00:00Z",
        ends_at: "2026-12-04T20:00:00Z",
        timezone: "Europe/Berlin",
        version: 1,
      },
    ],
    sessions: [],
  };
  const sections = done(snapshot, "2026-12-04", "Europe/Berlin", now);
  expect(sections.map((s: { title: string }) => s.title)).toEqual([
    "Today",
    "Yesterday",
  ]);
  expect(sections[0].items.map((i: { key: string }) => i.key)).toEqual([
    "e:ev",
    "t:new",
  ]);
  expect(sections[1].items.map((i: { key: string }) => i.key)).toEqual([
    "t:old",
  ]);
});
