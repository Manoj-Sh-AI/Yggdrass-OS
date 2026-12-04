import { parseQuick } from "../src/quick-parse";

// Manoj, 2026-12-04: quick add like Google's: write it in one line, see the chips.
const today = "2026-12-04"; // a Friday

it("reads a day, a time and a length, and keeps the rest as the title", () => {
  const p = parseQuick("Swim tomorrow 7am 45m", today);
  expect(p).toMatchObject({
    title: "Swim",
    day: "2026-12-05",
    time: "07:00",
    minutes: 45,
  });
  expect(p.phrases).toEqual({ day: "tomorrow", time: "7am", minutes: "45m" });
});

it("reads 24-hour times, 'at', noon and pm", () => {
  expect(parseQuick("Call 19:30", today).time).toBe("19:30");
  expect(parseQuick("Gym at 18", today).time).toBe("18:00");
  expect(parseQuick("Lunch noon", today).time).toBe("12:00");
  expect(parseQuick("Dinner 7:15 pm", today).time).toBe("19:15");
  expect(parseQuick("Wake 12am", today).time).toBe("00:00");
});

it("reads weekdays, dates and 'in N days'", () => {
  expect(parseQuick("Swim fri", today).day).toBe("2026-12-04"); // today is Friday
  expect(parseQuick("Swim next fri", today).day).toBe("2026-12-11");
  expect(parseQuick("Swim monday", today).day).toBe("2026-12-07");
  expect(parseQuick("Party 24 dec", today).day).toBe("2026-12-24");
  expect(parseQuick("Party dec 24th", today).day).toBe("2026-12-24");
  expect(parseQuick("Taxes 15.3.", today).day).toBe("2027-03-15"); // passed: next year
  expect(parseQuick("Visit 2027-01-02", today).day).toBe("2027-01-02");
  expect(parseQuick("Review in 3 days", today).day).toBe("2026-12-07");
  expect(parseQuick("Review in 2 weeks", today).day).toBe("2026-12-18");
});

it("reads lengths in hours and minutes", () => {
  expect(parseQuick("Write 1h", today).minutes).toBe(60);
  expect(parseQuick("Write 1.5h", today).minutes).toBe(90);
  expect(parseQuick("Write for 2 hours", today).minutes).toBe(120);
  expect(parseQuick("Write 1h 30m", today).minutes).toBe(90);
  expect(parseQuick("Write 20 min", today).title).toBe("Write");
});

it("reads 'by …' as the deadline, with an optional time", () => {
  const p = parseQuick("Report by mon 17:00", today);
  expect(p).toMatchObject({
    title: "Report",
    dueDay: "2026-12-07",
    dueTime: "17:00",
  });
  expect(p.day).toBeUndefined();
  expect(parseQuick("Report by 20 dec", today).dueDay).toBe("2026-12-20");
});

it("never cuts into words or reads nonsense", () => {
  const party = parseQuick("Plan Monday's party", today);
  expect(party.title).toBe("Plan Monday's party");
  expect(party.day).toBeUndefined();
  expect(parseQuick("Read 3 chapters", today).minutes).toBeUndefined();
  expect(parseQuick("Fix 31.2.", today).day).toBeUndefined();
  expect(parseQuick("Meet 25:00", today).time).toBeUndefined();
  expect(parseQuick("Buy 2 m of rope", today).minutes).toBeUndefined(); // under 5 minutes
});

it("leaves a phrase the user un-chipped as words", () => {
  const p = parseQuick("Watch tomorrow never dies", today, ["tomorrow"]);
  expect(p.title).toBe("Watch tomorrow never dies");
  expect(p.day).toBeUndefined();
});
