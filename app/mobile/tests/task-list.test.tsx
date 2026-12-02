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
  useWorkspace: () => ({
    timezone: "Europe/Berlin",
    revision: 0,
    changed: jest.fn(),
  }),
}));

test("New task opens the full task form", async () => {
  render(<TaskList active />);
  await waitFor(() => expect(api.planning).toHaveBeenCalled());
  fireEvent.press(screen.getByLabelText("New task"));
  expect(await screen.findByLabelText("Task title")).toBeTruthy();
  expect(screen.getByLabelText("Goal")).toBeTruthy();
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
