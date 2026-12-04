import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { TaskList } from "../src/task-list";
import { api } from "../src/api";

// Manoj, 2026-12-02: "when I click the new task it's not redirected to the form at all".
// New task on Today and Tasks opens the full form, starting on the day the list shows.
jest.mock("../src/api", () => ({
  api: {
    plan: jest.fn(async () => ({})),
    folders: jest.fn(async () => []),
    planning: jest.fn(async () => ({
      tasks: [],
      sessions: [],
      events: [],
      blocks: [],
      server_now: new Date().toISOString(),
    })),
  },
}));
jest.mock("../src/workspace", () => ({
  planningKey: (start: string, end: string, tz: string) =>
    `planning:${start}:${end}:${tz}`,
  useWorkspace: () => ({
    timezone: "Europe/Berlin",
    revision: 0,
    changed: jest.fn(),
  }),
}));

beforeEach(() => jest.clearAllMocks());

// Manoj, 2026-12-04: quick add first, written in one line; More details opens the full form.
test("New task opens quick add, which reads the line and saves the task and its time", async () => {
  (api.plan as jest.Mock).mockClear().mockResolvedValueOnce({ id: "t1" });
  render(<TaskList active />);
  await waitFor(() => expect(api.planning).toHaveBeenCalled());
  fireEvent.press(screen.getByLabelText("New task"));
  fireEvent.changeText(
    screen.getByLabelText("Title, date and time"),
    "Swim tomorrow 7am 45m",
  );
  expect(screen.getByLabelText("Tomorrow")).toBeTruthy();
  expect(screen.getByLabelText("07:00")).toBeTruthy();
  expect(screen.getByLabelText("45 min")).toBeTruthy();
  fireEvent.press(screen.getByText("Add"));
  await waitFor(() => expect(api.plan).toHaveBeenCalledTimes(2));
  const [kind, task] = (api.plan as jest.Mock).mock.calls[0];
  expect(kind).toBe("task.create");
  expect(task).toMatchObject({
    title: "Swim",
    objective: "Swim",
    estimated_minutes: 45,
  });
  expect((api.plan as jest.Mock).mock.calls[1][0]).toBe("block.create");
  expect((api.plan as jest.Mock).mock.calls[1][1]).toMatchObject({
    task_id: "t1",
    duration_minutes: 45,
  });
  expect((api.plan as jest.Mock).mock.calls[1][1].start).toMatch(/T07:00$/);
});

test("More details opens the full form with what was written", async () => {
  render(<TaskList active />);
  fireEvent.press(await screen.findByLabelText("New task"));
  fireEvent.changeText(
    screen.getByLabelText("Title, date and time"),
    "Read 20 min",
  );
  fireEvent.press(screen.getByText("More details"));
  expect(await screen.findByLabelText("Task title")).toBeTruthy();
  expect(screen.getByLabelText("Task title").props.value).toBe("Read");
  expect(screen.getByLabelText("Goal").props.value).toBe("Read"); // starts as the title
  expect(screen.getByDisplayValue("20")).toBeTruthy();
  expect(screen.getByText("Save task")).toBeTruthy();
});

// "Exact deadline � optional �" showed on the phone (2026-12-02): a broken character in
// the source. No screen text may contain the replacement character.
test("no source file holds a broken character", () => {
  const { readdirSync, readFileSync } = require("fs");
  const { join } = require("path");
  const folder = join(__dirname, "../src");
  for (const name of readdirSync(folder))
    if (/\.(tsx?|js)$/.test(name))
      expect([
        name,
        readFileSync(join(folder, name), "utf8").includes("�"),
      ]).toEqual([name, false]);
});

// Manoj, 2026-12-02: a task has a start time (its time block) and can be deleted for good.
test("a start time saves the task's time block, as long as the estimate", async () => {
  const { TaskEditor } = require("../src/tasks");
  (api.plan as jest.Mock).mockResolvedValueOnce({ id: "new-task", version: 1 });
  render(<TaskEditor task={null} onClose={jest.fn()} onSaved={jest.fn()} />);
  fireEvent.changeText(screen.getByLabelText("Task title"), "Invented swim");
  fireEvent.changeText(screen.getByLabelText("Goal"), "Swim 20 lengths");
  fireEvent.changeText(
    screen.getByLabelText("Start date (YYYY-MM-DD) · empty means the due date"),
    "2026-12-24",
  );
  fireEvent.changeText(screen.getByLabelText("Start time (HH:mm)"), "09:30");
  fireEvent.press(screen.getByText("Save task"));
  await waitFor(() =>
    expect(api.plan).toHaveBeenCalledWith(
      "block.create",
      expect.objectContaining({
        task_id: "new-task",
        start: "2026-12-24T09:30",
        duration_minutes: 30,
      }),
    ),
  );
});

test("a bad start time is refused before anything is saved", async () => {
  const { TaskEditor } = require("../src/tasks");
  render(<TaskEditor task={null} onClose={jest.fn()} onSaved={jest.fn()} />);
  fireEvent.changeText(screen.getByLabelText("Task title"), "Invented");
  fireEvent.changeText(screen.getByLabelText("Goal"), "Invented goal");
  fireEvent.changeText(screen.getByLabelText("Start time (HH:mm)"), "9.30");
  fireEvent.press(screen.getByText("Save task"));
  expect(
    await screen.findByText("Write the start time like 09:30."),
  ).toBeTruthy();
  expect(api.plan).not.toHaveBeenCalledWith(
    "task.create",
    expect.anything(),
    undefined,
    undefined,
  );
});

test("Delete task asks first, then deletes it for good", async () => {
  const { Alert } = require("react-native");
  const { TaskDetails } = require("../src/tasks");
  const alert = jest.spyOn(Alert, "alert");
  const onClose = jest.fn();
  const task = {
    id: "task-x",
    title: "Invented gone",
    objective: "x",
    state: "todo",
    progress: 0,
    actual_seconds: 0,
    estimated_minutes: 30,
    version: 3,
    description: "",
    due_date: null,
    done: false,
  };
  render(
    <TaskDetails
      task={task}
      snapshot={{
        tasks: [task],
        sessions: [],
        blocks: [],
        server_now: new Date().toISOString(),
      }}
      onClose={onClose}
      onChanged={jest.fn()}
    />,
  );
  fireEvent.press(screen.getByText("Delete task"));
  expect(api.plan).not.toHaveBeenCalledWith("task.delete", {}, "task-x", 3);
  const buttons = alert.mock.calls[0][2] as {
    text: string;
    onPress?: () => void;
  }[];
  buttons.find((b) => b.text === "Delete")!.onPress!();
  await waitFor(() =>
    expect(api.plan).toHaveBeenCalledWith("task.delete", {}, "task-x", 3),
  );
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});
