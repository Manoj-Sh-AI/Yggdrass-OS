import { act, render, screen } from "@testing-library/react-native";
import { OfflineBanner } from "../src/offline";
import { request, restore } from "../src/api";

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () =>
    JSON.stringify({
      origin: "https://invented.example",
      token: "x".repeat(43),
      expires_at: "2099-01-01T00:00:00Z",
    }),
  ),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

// 2026-12-04: when the application cannot be reached, the screens keep the saved data
// and a banner says so; the first answer that gets through hides it again.
test("the banner shows while the application cannot be reached", async () => {
  global.fetch = jest.fn(
    async () => new Response("{}", { status: 200 }),
  ) as never;
  await restore(); // signed in
  render(<OfflineBanner />);
  expect(screen.queryByText(/Offline/)).toBeNull();
  global.fetch = jest.fn(async () => {
    throw new TypeError("Network request failed");
  }) as never;
  await act(async () => {
    await request("anything").catch(() => {});
  });
  expect(screen.getByText("Offline · showing what was saved")).toBeTruthy();
  global.fetch = jest.fn(
    async () => new Response("{}", { status: 200 }),
  ) as never;
  await act(async () => {
    await request("anything");
  });
  expect(screen.queryByText(/Offline/)).toBeNull();
});
