import { render, screen } from "@testing-library/react-native";
import {
  ActivityScreen,
  dayStart,
  money,
  took,
  when,
  type Activity,
} from "../src/activity";
import { clearStore } from "../src/store";

const mockRequest = jest.fn();
jest.mock("../src/api", () => ({
  request: (...args: unknown[]) => mockRequest(...args),
}));

const now = new Date();
const earlier = new Date(now.getTime() - 3 * 86400000);
const activity: Activity = {
  day_start: dayStart(now),
  since: earlier.toISOString(),
  days: 7,
  cost_usd: { today: 0.75, window: 1.75 },
  tokens: { today: 120, window: 1750 },
  calls: { today: 1, answered_today: 1, window: 3, answered_window: 2 },
  groups: [
    {
      kind: "source",
      name: "chat",
      runs: 2,
      failures: 1,
      median_ms: 2000,
      last_run: now.toISOString(),
    },
    {
      kind: "agent",
      name: "yggdras · chat",
      runs: 1,
      failures: 0,
      median_ms: 450,
      last_run: earlier.toISOString(),
    },
    {
      kind: "skill",
      name: "calendar",
      runs: 1,
      failures: 0,
      median_ms: null,
      last_run: now.toISOString(),
    },
  ],
  failures: [
    {
      at: now.toISOString(),
      kind: "source",
      name: "chat · quick",
      error: "Model refused",
    },
  ],
};

beforeEach(() => {
  clearStore();
  mockRequest.mockReset();
});

test("helpers format money, durations and local times", () => {
  expect(money(0)).toBe("$0.00");
  expect(money(0.004)).toBe("<$0.01");
  expect(money(1.755)).toBe("$1.75");
  expect(took(null)).toBe("–");
  expect(took(450)).toBe("450 ms");
  expect(took(2000)).toBe("2.0 s");
  expect(took(180000)).toBe("3 min");
  const at = new Date(2026, 11, 3, 9, 5);
  expect(when(at.toISOString(), new Date(2026, 11, 3, 20, 0))).toBe("09:05");
  expect(when(at.toISOString(), new Date(2026, 11, 5, 20, 0))).toBe(
    "3 Dec 09:05",
  );
  const midnight = new Date(dayStart(new Date(2026, 11, 5, 15, 30)));
  expect([
    midnight.getHours(),
    midnight.getMinutes(),
    midnight.getDate(),
  ]).toEqual([0, 0, 5]);
});

test("asks for today from the phone's midnight and shows cost, calls, groups and failures", async () => {
  mockRequest.mockResolvedValue(activity);
  render(<ActivityScreen active />);
  expect(await screen.findByText("$0.75")).toBeTruthy();
  expect(mockRequest).toHaveBeenCalledWith(
    `activity?day_start=${encodeURIComponent(dayStart())}&days=7`,
  );
  expect(screen.getByText("$1.75")).toBeTruthy();
  expect(screen.getByText("120 tokens")).toBeTruthy();
  expect(screen.getByText("2 answered")).toBeTruthy();
  expect(screen.getByText("Requests")).toBeTruthy();
  expect(screen.getByText("Chat agents")).toBeTruthy();
  expect(screen.getByText("Skills")).toBeTruthy();
  expect(screen.getByText(/2 runs · 1 failed · median 2\.0 s/)).toBeTruthy();
  expect(screen.getByText("Model refused")).toBeTruthy();
});

test("an empty week says so", async () => {
  mockRequest.mockResolvedValueOnce({ ...activity, groups: [], failures: [] });
  render(<ActivityScreen active />);
  expect(await screen.findByText("Nothing failed.")).toBeTruthy();
  expect(screen.getByText("No runs in the last 7 days.")).toBeTruthy();
});

test("a failed load shows the error", async () => {
  mockRequest.mockRejectedValueOnce(
    new Error("Cannot reach your application."),
  );
  render(<ActivityScreen active />);
  expect(
    await screen.findByText("Cannot reach your application."),
  ).toBeTruthy();
});
