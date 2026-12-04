import { act, render, screen, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import {
  clearStore,
  ensure,
  invalidate,
  peek,
  RETRY_AFTER,
  seed,
  useStore,
} from "../src/store";

// Manoj, 2026-12-04: "it should load and keep it when the app starts, not fetch every time
// we switch". The store shows cached data at once and refreshes only when it must.
function Show({
  name,
  loader,
  active = true,
}: {
  name: string;
  loader: () => Promise<string>;
  active?: boolean;
}) {
  const { data, loading } = useStore("k", loader, { active, maxAge: 60000 });
  return <Text>{loading ? `${name}: loading` : `${name}: ${data}`}</Text>;
}

beforeEach(() => clearStore());

test("two screens on the same data share one request", async () => {
  const loader = jest.fn(async () => "v1");
  render(
    <>
      <Show name="a" loader={loader} />
      <Show name="b" loader={loader} />
    </>,
  );
  expect(await screen.findByText("a: v1")).toBeTruthy();
  expect(screen.getByText("b: v1")).toBeTruthy();
  expect(loader).toHaveBeenCalledTimes(1);
});

test("a fresh value shows at once and is not fetched again on a tab switch", async () => {
  const loader = jest.fn(async () => "v1");
  await ensure("k", loader, 60000);
  const view = render(<Show name="a" loader={loader} active={false} />);
  expect(screen.getByText("a: v1")).toBeTruthy(); // no loading state
  view.rerender(<Show name="a" loader={loader} active />); // the tab opens
  await act(async () => {});
  expect(loader).toHaveBeenCalledTimes(1);
});

test("a change marks it stale and the open screen refreshes quietly", async () => {
  let n = 0;
  const loader = jest.fn(async () => `v${++n}`);
  render(<Show name="a" loader={loader} />);
  expect(await screen.findByText("a: v1")).toBeTruthy();
  act(() => invalidate("k"));
  expect(screen.getByText("a: v1")).toBeTruthy(); // the old value stays meanwhile
  await waitFor(() => expect(screen.getByText("a: v2")).toBeTruthy());
});

test("the phone's copy seeds the screen before the server answers", () => {
  seed("k", "saved", Date.now());
  expect(peek("k")).toBe("saved");
  render(<Show name="a" loader={() => new Promise(() => {})} />);
  expect(screen.getByText("a: saved")).toBeTruthy();
});

// 2026-12-04: a failing request retried at once in a loop, filled the phone's memory and got
// the app killed. A failure now waits RETRY_AFTER before the screen tries again.
test("a failing load waits before retrying instead of looping", async () => {
  jest.useFakeTimers();
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const loader = jest.fn(async () => {
      throw new Error("down");
    });
    render(<Show name="a" loader={loader} />);
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(loader).toHaveBeenCalledTimes(1);
    await act(async () => {
      jest.advanceTimersByTime(RETRY_AFTER);
    });
    expect(loader).toHaveBeenCalledTimes(2);
    invalidate("k"); // an explicit retry does not wait
    await act(async () => {
      await Promise.resolve();
    });
    expect(loader).toHaveBeenCalledTimes(3);
  } finally {
    warn.mockRestore();
    jest.useRealTimers();
  }
});
