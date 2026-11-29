import { describe, expect, it } from "vitest";
import { backendTimeout } from "../src/lib/backend-timeout";

describe("backendTimeout", () => {
  it("gives brain writes, including the daily-log push, a minute", () => {
    expect(backendTimeout("application/daily-log/push", false)).toBe(60000);
    expect(backendTimeout("notes/create", false)).toBe(60000);
    expect(backendTimeout("yggdras/cards/abc", false)).toBe(60000);
  });
  it("keeps the shorter limits elsewhere", () => {
    expect(backendTimeout("application/daily-log", false)).toBe(12000);
    expect(backendTimeout("yggdras/connectors/x/y", true)).toBe(45000);
    expect(backendTimeout("application/agents/reviews/resolve", false)).toBe(
      30000,
    );
    expect(backendTimeout("application/tasks", false)).toBe(12000);
  });
});
