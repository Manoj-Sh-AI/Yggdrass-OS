import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { api } from "../src/api";
import { ReviewCards, describe as describeReview } from "../src/review-cards";

jest.mock("../src/api", () => ({
  api: {
    reviews: jest.fn(),
    resolve: jest.fn(async () => ({ state: "accepted" })),
  },
}));

const note = {
  id: "p-note",
  version: 1,
  agent_id: "yggdras",
  conversation_id: "c-1",
  blocked: "",
  current: null,
  payload: {
    operation: "note.create",
    explanation: "Save it.",
    data: {
      slug: "note-1",
      text: '---\nslug: note-1\nname: "Swim lessons plan"\n---\n\n## Summary\n\nA friend will teach me.\n\n## Facts\n',
    },
  },
};
const event = {
  ...note,
  id: "p-event",
  payload: {
    operation: "event.create",
    explanation: "You asked for it.",
    data: {
      title: "Swim",
      start: "2026-11-30T08:30:00Z",
      timezone: "Europe/Berlin",
    },
  },
};
const other = { ...event, id: "p-elsewhere", conversation_id: "c-2" };

it("describes a note by its title and summary, an event by its title and time", () => {
  expect(describeReview(note, "Europe/Berlin")).toEqual({
    title: "Swim lessons plan",
    detail: "A friend will teach me.",
  });
  expect(describeReview(event, "Europe/Berlin")).toEqual({
    title: "Swim",
    detail: "Mon 30 Nov, 09:30",
  });
});

it("describes a proposed skill by its name, description and cadence", () => {
  const skill = {
    ...note,
    id: "p-skill",
    payload: {
      operation: "skill.create",
      explanation: "Add your skill.",
      data: {
        name: "sunday-review",
        description: "Review the invented week.",
        cadence: "scheduled",
        schedule: "sun 10:00",
      },
    },
  };
  expect(describeReview(skill, "Europe/Berlin")).toEqual({
    title: "Sunday review",
    detail: "Review the invented week. (Scheduled · sun 10:00)",
  });
});

const improve = {
  ...note,
  id: "p-improve",
  conversation_id: null,
  payload: {
    operation: "skill.improve",
    explanation: "Improve “plan-week”: replayed 3 flagged runs.",
    data: {
      skill: "plan-week",
      lesson: "Ask which week before planning it.",
      body: "Invented instructions.",
    },
  },
};

it("describes a skill improvement by the skill and its lesson, in any chat", async () => {
  expect(describeReview(improve, "Europe/Berlin")).toEqual({
    title: "Plan week",
    detail: "Ask which week before planning it.",
  });
  (api.reviews as jest.Mock).mockResolvedValue({ reviews: [improve, other] });
  render(<ReviewCards conversationId="c-1" />);
  expect(await screen.findByText("Improve a skill")).toBeTruthy();
  expect(screen.getByText("Ask which week before planning it.")).toBeTruthy();
  expect(screen.queryByText("Swim")).toBeNull(); // c-2's card stays in c-2
  fireEvent.press(screen.getByText("Do it"));
  await waitFor(() =>
    expect(api.resolve).toHaveBeenCalledWith("p-improve", 1, "accept"),
  );
});

it("shows only this chat's cards; a note says Push to second brain / Delete, a change Do it / Cancel", async () => {
  (api.reviews as jest.Mock).mockResolvedValue({
    reviews: [note, event, other],
  });
  render(<ReviewCards conversationId="c-1" />);
  expect(await screen.findByText("Save to your second brain")).toBeTruthy();
  expect(screen.getByText("New event")).toBeTruthy();
  expect(screen.queryByText("p-elsewhere")).toBeNull();
  expect(screen.getAllByText(/Push to second brain|Do it/)).toHaveLength(2);
  fireEvent.press(screen.getByText("Push to second brain"));
  await waitFor(() =>
    expect(api.resolve).toHaveBeenCalledWith("p-note", 1, "accept"),
  );
  expect(await screen.findByText("Saved to your second brain.")).toBeTruthy();
  fireEvent.press(screen.getByText("Cancel"));
  await waitFor(() =>
    expect(api.resolve).toHaveBeenCalledWith("p-event", 1, "dismiss"),
  );
  expect(await screen.findByText("Cancelled. Nothing changed.")).toBeTruthy();
});
