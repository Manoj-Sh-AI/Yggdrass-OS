import { fireEvent, render, screen } from "@testing-library/react-native";
import {
  Connectors,
  Skills,
  connectorState,
  groupConnectors,
  unlockedBy,
} from "../src/catalogs";
import {
  cadenceLabel,
  groupByDomain,
  slashMatches,
  useSkillPick,
} from "../src/skill-picker";

const mockRequest = jest.fn();
jest.mock("../src/api", () => ({
  request: (...args: unknown[]) => mockRequest(...args),
}));

const gmail = {
  name: "gmail",
  title: "Gmail",
  domain: "email",
  group: "Google",
  description: "Search and read mail.",
  status: "connected" as const,
  enabled: true,
  missing_env: [],
  tools: ["gmail__search"],
  tool_count: 3,
};
const notion = {
  ...gmail,
  name: "notion",
  title: "Notion",
  domain: "documents",
  group: "Notes & docs",
  status: "available" as const,
  enabled: false,
};
const skills = [
  {
    name: "send-email",
    description: "Draft and send.",
    domains: ["email"],
    area: "productivity",
    cadence: "on-demand" as const,
    source: "file" as const,
  },
  {
    name: "morning-brief",
    description: "The start of the day.",
    domains: ["tasks"],
    area: "productivity",
    cadence: "scheduled" as const,
    schedule: "daily first-call",
    source: "file" as const,
  },
  {
    name: "invented-walk",
    description: "An invented walk.",
    domains: [],
    area: "01-health",
    cadence: "on-demand" as const,
    input: "route",
    source: "user" as const,
  },
  {
    name: "gone-folder",
    description: "Its folder was removed.",
    domains: [],
    area: "29-removed",
    cadence: "on-demand" as const,
  },
];
const folders = [
  { code: "01", value: "01-health", name: "Health", notes: 3, own: false },
  { code: "20", value: "20-invented", name: "Invented", notes: 0, own: true },
];

beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (path: string) => {
    if (path === "yggdras/connectors") return [notion, gmail];
    if (path === "yggdras/skills") return skills;
    if (path === "notes/folders") return { folders };
    if (path === "yggdras/skills/send-email")
      return { ...skills[0], instructions: "Tone: short, warm and direct." };
    throw new Error(`unexpected ${path}`);
  });
});

test("helpers group apps and say where each stands", () => {
  expect(unlockedBy(gmail, skills)).toEqual(["send-email"]);
  expect(connectorState(gmail)).toBe("Connected · 3 tools");
  expect(connectorState(notion)).toBe("Not connected");
  expect(groupConnectors([notion, gmail]).map((g) => g.group)).toEqual([
    "Notes & docs",
    "Google",
  ]);
});

test("the phone lists the app directory read-only and never connects", async () => {
  render(<Connectors active />);
  expect(await screen.findByText("Gmail")).toBeTruthy();
  expect(screen.getByText("Used by Send email")).toBeTruthy();
  expect(screen.queryByText("Connect")).toBeNull();
  fireEvent.changeText(screen.getByLabelText(/Find an app/), "noti");
  expect(screen.queryByText("Gmail")).toBeNull();
  expect(screen.getByText("Notion")).toBeTruthy();
  expect(
    mockRequest.mock.calls.every(
      ([, init]) => !init || (init as RequestInit).method === undefined,
    ),
  ).toBe(true);
});

test("a skill opens to show its instructions", async () => {
  render(<Skills active />);
  fireEvent.press(await screen.findByLabelText("Open Send email"));
  expect(await screen.findByText("Tone: short, warm and direct.")).toBeTruthy();
  expect(screen.queryByText("Experience")).toBeNull();
});

test("an improved skill shows the lessons Manoj approved as its experience", async () => {
  mockRequest.mockImplementation(async (path: string) => {
    if (path === "yggdras/skills") return skills;
    if (path === "notes/folders") return { folders };
    if (path === "yggdras/skills/send-email")
      return {
        ...skills[0],
        instructions: "Tone: short.",
        experience: ["Ask who it is for first."],
      };
    return [];
  });
  render(<Skills active />);
  fireEvent.press(await screen.findByLabelText("Open Send email"));
  expect(await screen.findByText("Experience")).toBeTruthy();
  expect(screen.getByText("• Ask who it is for first.")).toBeTruthy();
});

test("skills are grouped by domain: system domains, every folder, then Other", () => {
  const groups = groupByDomain(skills, folders);
  expect(groups.map((g) => [g.domain.name, g.skills.map((s) => s.name)])).toEqual([
    ["Memory", []],
    ["Productivity", ["send-email", "morning-brief"]],
    ["Health", ["invented-walk"]],
    ["Invented", []],
    ["Other", ["gone-folder"]],
  ]);
  expect(cadenceLabel(skills[1])).toBe("Scheduled · daily first call");
  expect(cadenceLabel(skills[0])).toBe("On demand");
  expect(slashMatches("/walk", skills)?.map((s) => s.name)).toEqual([
    "invented-walk",
  ]);
  expect(slashMatches("plain text", skills)).toBeNull();
});

test("the domain grid shows cadence badges and a tap opens chat with the skill", async () => {
  const onUse = jest.fn();
  const picked: string[] = [];
  const Probe = () => {
    useSkillPick((s) => picked.push(s.name));
    return null;
  };
  render(
    <>
      <Skills active onUse={onUse} />
      <Probe />
    </>,
  );
  expect(await screen.findByText("Health")).toBeTruthy();
  expect(screen.getByText("Invented")).toBeTruthy();
  expect(screen.getByText("Scheduled · daily first call")).toBeTruthy();
  expect(screen.getByText("yours")).toBeTruthy();
  fireEvent.press(screen.getByLabelText("Use Invented walk in chat"));
  expect(onUse).toHaveBeenCalled();
  expect(picked).toEqual(["invented-walk"]);
});
