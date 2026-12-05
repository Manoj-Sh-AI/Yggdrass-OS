import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { Chat } from "../src/chat";
import { api, request } from "../src/api";
import { pickSkill } from "../src/skill-picker";

jest.mock("../src/api", () => ({
  request: jest.fn(async () => [
    {
      name: "deep-research",
      description: "Research one topic.",
      domains: ["brain"],
      area: "memory",
      cadence: "on-demand",
      input: "topic",
    },
    {
      name: "morning-brief",
      description: "The start of the day.",
      domains: [],
      area: "productivity",
      cadence: "scheduled",
      schedule: "daily first-call",
    },
  ]),
  api: {
    conversations: jest.fn(),
    catalog: jest.fn(),
    history: jest.fn(),
    chat: jest.fn(),
    reviews: jest.fn(async () => ({ reviews: [] })),
    resolve: jest.fn(),
  },
}));
const conversation = {
  id: "conversation-one",
  title: "Invented conversation",
  version: 2,
  agent_id: "yggdras",
  model_id: "default",
  archived: false,
};
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  (api.conversations as jest.Mock).mockResolvedValue({
    conversations: [conversation],
    next: null,
  });
  (api.catalog as jest.Mock).mockResolvedValue({
    catalog: {
      agents: [
        {
          id: "yggdras",
          name: "Yggdras",
          available: false,
          models: ["default"],
        },
      ],
      models: [{ id: "default", name: "Default", available: false }],
    },
  });
  (api.history as jest.Mock).mockResolvedValue({
    conversation,
    messages: [
      {
        id: "message",
        role: "user",
        content: "An invented saved message",
        version: 1,
        ordinal: 1,
        deleted_at: null,
      },
    ],
    requests: [
      { id: "request", user_message_id: "message", state: "held", version: 1 },
    ],
    attachments: [],
    next_before: null,
  });
});
afterEach(() => jest.useRealTimers());
async function openChat() {
  render(<Chat active />);
  await act(async () => {
    jest.advanceTimersByTime(250);
  });
  fireEvent.press(screen.getByLabelText("Chats and tools")); // the drawer
  fireEvent.press(screen.getByLabelText("Open Invented conversation"));
  await waitFor(() =>
    expect(screen.getByText("An invented saved message")).toBeTruthy(),
  );
}
test("opens saved conversation without automatically processing held messages", async () => {
  await openChat();
  expect(api.chat).not.toHaveBeenCalled();
  expect(screen.getByText("Saved. Not sent to an agent.")).toBeTruthy();
});
test("an unavailable agent saves a message without queueing it for later processing", async () => {
  await openChat();
  (api.chat as jest.Mock).mockResolvedValue({});
  fireEvent.changeText(screen.getByLabelText("Message"), "My invented draft");
  fireEvent.press(screen.getByLabelText("Save message"));
  await waitFor(() =>
    expect(api.chat).toHaveBeenCalledWith(
      "message.send",
      { content: "My invented draft", attachment_ids: [], deliver: false },
      conversation.id,
    ),
  );
});
test("failed message submission preserves the complete editable draft", async () => {
  await openChat();
  (api.chat as jest.Mock).mockRejectedValue(new Error("Connection lost"));
  fireEvent.changeText(
    screen.getByLabelText("Message"),
    "Do not lose this invented message",
  );
  fireEvent.press(screen.getByLabelText("Save message"));
  await waitFor(() => expect(screen.getByText("Connection lost")).toBeTruthy());
  expect(
    screen.getByDisplayValue("Do not lose this invented message"),
  ).toBeTruthy();
});

// Manoj, 2026-12-04: chat opens on a new chat, like Claude's app; the first message creates it.
test("chat opens on a new chat and the first message creates the conversation", async () => {
  render(<Chat active />);
  await act(async () => {
    jest.advanceTimersByTime(250);
  });
  expect(screen.getByText("What's on your mind?")).toBeTruthy();
  (api.chat as jest.Mock)
    .mockResolvedValueOnce({ conversation })
    .mockResolvedValue({});
  fireEvent.changeText(screen.getByLabelText("Message"), "Plan my week");
  fireEvent.press(screen.getByLabelText("Send"));
  await waitFor(() =>
    expect(api.chat).toHaveBeenCalledWith("conversation.create", {
      title: "Plan my week",
    }),
  );
  await waitFor(() =>
    expect(api.chat).toHaveBeenCalledWith(
      "message.send",
      { content: "Plan my week", attachment_ids: [], deliver: false },
      conversation.id,
    ),
  );
});

// Phase 2 (2026-12-05): "/" lists skills; the chosen one is sent as `skill` and asks for its input.
test('typing "/" lists skills and the chosen one travels with the message', async () => {
  await openChat();
  (api.chat as jest.Mock).mockResolvedValue({});
  fireEvent.changeText(screen.getByLabelText("Message"), "/dee");
  fireEvent.press(await screen.findByLabelText("Use Deep research"));
  expect(request).toHaveBeenCalledWith("yggdras/skills");
  expect(screen.queryByLabelText("Use Morning brief")).toBeNull();
  expect(screen.getByText("Using Deep research")).toBeTruthy();
  expect(screen.getByPlaceholderText("Your topic")).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText("Message"), "Swimming");
  fireEvent.press(screen.getByLabelText("Save message"));
  await waitFor(() =>
    expect(api.chat).toHaveBeenCalledWith(
      "message.send",
      {
        content: "Swimming",
        attachment_ids: [],
        deliver: false,
        skill: "deep-research",
      },
      conversation.id,
    ),
  );
  expect(screen.queryByText("Using Deep research")).toBeNull();
});

test("a skill picked on the Skills page is ready in the composer", async () => {
  await openChat();
  act(() =>
    pickSkill({
      name: "morning-brief",
      description: "The start of the day.",
      domains: [],
      cadence: "scheduled",
      schedule: "daily first-call",
    }),
  );
  expect(screen.getByText("Using Morning brief")).toBeTruthy();
  expect(screen.getByDisplayValue("Morning brief")).toBeTruthy();
  fireEvent.press(screen.getByLabelText("Remove skill"));
  expect(screen.queryByText("Using Morning brief")).toBeNull();
});
