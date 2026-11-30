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

it("stays off Today once the log is in the brain", async () => {
  (api.dailyLog as jest.Mock).mockResolvedValueOnce({
    slug: "yggdras-log-2026-11-30",
    title: "Yggdras log · 30 Nov 2026",
    summary: "A quiet day.",
    facts: [],
    pushed: true,
  });
  render(<DailyLogCard day="2026-11-30" timezone="Europe/Berlin" hour={19} />);
  await waitFor(() => expect(api.dailyLog).toHaveBeenCalled());
  expect(screen.queryByText("Push to brain")).toBeNull();
});

it("remembers Delete for the day, so reopening the app keeps it gone", async () => {
  const store = jest.requireMock("expo-secure-store");
  const { unmount } = render(
    <DailyLogCard day="2026-11-29" timezone="Europe/Berlin" hour={19} />,
  );
  fireEvent.press(await screen.findByText("Delete"));
  await waitFor(() =>
    expect(store.setItemAsync).toHaveBeenCalledWith(
      "yggdras.mobile.daily-log-hidden",
      "2026-11-29",
    ),
  );
  unmount();
  (api.dailyLog as jest.Mock).mockClear();
  store.getItemAsync.mockResolvedValueOnce("2026-11-29");
  render(<DailyLogCard day="2026-11-29" timezone="Europe/Berlin" hour={19} />);
  await waitFor(() => expect(store.getItemAsync).toHaveBeenCalled());
  expect(api.dailyLog).not.toHaveBeenCalled();
  expect(screen.queryByText("Delete")).toBeNull();
});
