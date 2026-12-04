import { fireEvent, render, screen } from "@testing-library/react-native";
import { Embedded } from "../src/embedded";

const mockInject = jest.fn();
jest.mock("../src/api", () => ({
  session: () => ({
    origin: "http://127.0.0.1:3300",
    token: "invented-test-token",
  }),
  sessionExpired: jest.fn(),
}));
jest.mock("react-native-webview", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    WebView: React.forwardRef((props: object, ref: unknown) => {
      React.useImperativeHandle(ref, () => ({ injectJavaScript: mockInject }));
      return React.createElement(View, { ...props, testID: "embedded-view" });
    }),
  };
});

test("Notes stays loaded across tab switches and refreshes only after time away", () => {
  // Load once, keep it (Manoj, 2026-12-04): a tab switch never refetches; coming back to
  // the app after more than 5 minutes refreshes quietly, without reloading an open draft.
  const { AppState } = require("react-native");
  const appState = jest.spyOn(AppState, "addEventListener");
  const view = render(<Embedded view="notes" active />);
  fireEvent(screen.getByTestId("embedded-view"), "loadEnd");
  view.rerender(<Embedded view="notes" active={false} />);
  view.rerender(<Embedded view="notes" active />);
  expect(mockInject).not.toHaveBeenCalled(); // a tab switch: nothing refetched
  const onChange = appState.mock.calls[appState.mock.calls.length - 1][1] as (
    s: string,
  ) => void;
  const now = Date.now();
  jest.spyOn(Date, "now").mockReturnValue(now + 6 * 60000);
  onChange("active");
  expect(mockInject).toHaveBeenCalledTimes(1);
  expect(mockInject.mock.calls[0][0]).toContain("yggdras:foreground");
  expect(mockInject.mock.calls[0][0]).not.toContain("invented-test-token");
  const source = screen.getByTestId("embedded-view").props.source;
  expect(source.method).toBe("POST");
  expect(source.uri).not.toContain("invented-test-token");
  (Date.now as jest.Mock).mockRestore();
});
