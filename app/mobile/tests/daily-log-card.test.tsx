import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { api } from "../src/api";
import { DailyLogCard } from "../src/daily-log-card";

jest.mock("../src/api", () => ({
  api: {
    dailyLog: jest.fn(async () => ({
      slug: "yggdras-log-2026-11-29",
      title: "Yggdras log · 29 Nov 2026",
      summary: "What Yggdras did.",
      facts: ["Rang 6 call(s): 5 answered, 1 missed or declined"],
    })),
    pushDailyLog: jest.fn(async () => ({ pushed: true })),
  },
}));

it("waits until the evening, then offers the day's log and pushes it only on tap", async () => {
  const { rerender } = render(
    <DailyLogCard day="2026-11-29" timezone="Europe/Berlin" hour={12} />,
  );
  expect(api.dailyLog).not.toHaveBeenCalled();
  rerender(
    <DailyLogCard day="2026-11-29" timezone="Europe/Berlin" hour={19} />,
  );
  expect(await screen.findByText("Yggdras log · 29 Nov 2026")).toBeTruthy();
  expect(api.pushDailyLog).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText("Push to brain"));
  await waitFor(() =>
    expect(api.pushDailyLog).toHaveBeenCalledWith(
      "2026-11-29",
      "Europe/Berlin",
    ),
  );
  expect(
    await screen.findByText("Yggdras's log is in your second brain."),
  ).toBeTruthy();
});
