import { addDays } from "./dates";

/**
 * Plain-language quick add (Manoj, 2026-12-04: the task form "feels very old"; look at how
 * Google and others do it). Deterministic, free code, never a model: it finds the date,
 * time, length and deadline written in a title ("swim tomorrow 7am 45m", "report by fri
 * 17:00") and shows them as chips. Anything it does not recognise stays in the title.
 * A phrase the user removes as a chip is passed back in `ignored` and is left as words.
 */
export type Parsed = {
  title: string;
  /** Planned start day (YYYY-MM-DD). */
  day?: string;
  /** Planned start time (HH:mm). */
  time?: string;
  /** Length in minutes. */
  minutes?: number;
  /** "by …": the due day, and the exact deadline time if one was written. */
  dueDay?: string;
  dueTime?: string;
  /** The phrases that became chips, by field (to show and to undo). */
  phrases: Partial<Record<"day" | "time" | "minutes" | "due", string>>;
};

const WEEKDAYS: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};
const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};
// A phrase ends at a space, punctuation or the end, never inside a word ("Monday's").
const END = "(?![\\w'’])";
const START = "(?<![\\w'’])";
const weekday = Object.keys(WEEKDAYS).join("|");
const month = Object.keys(MONTHS).join("|");
const DAY_PATTERN = [
  "today",
  "tomorrow",
  "tmrw",
  `(?:next\\s+)?(?:${weekday})`,
  "in\\s+\\d{1,3}\\s+(?:days?|weeks?)",
  "\\d{4}-\\d{2}-\\d{2}",
  `\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${month})`,
  `(?:${month})\\s+\\d{1,2}(?:st|nd|rd|th)?`,
  "\\d{1,2}[./]\\d{1,2}\\.?",
].join("|");
const TIME_PATTERN = [
  "noon",
  "midnight",
  "\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)",
  "(?:[01]?\\d|2[0-3]):[0-5]\\d",
  "at\\s+(?:[01]?\\d|2[0-3])(?::[0-5]\\d)?",
].join("|");
const LENGTH_PATTERN =
  "(?:for\\s+)?(?:\\d+(?:\\.\\d+)?\\s*(?:h|hr|hrs|hours?)(?:\\s*\\d{1,2}\\s*(?:m|min|mins|minutes?))?|\\d{1,3}\\s*(?:m|min|mins|minutes?))";

const pad = (n: number) => String(n).padStart(2, "0");

function weekdayOf(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function dayFrom(phrase: string, today: string): string | undefined {
  const p = phrase.toLowerCase().replace(/\s+/g, " ").trim();
  if (p === "today") return today;
  if (p === "tomorrow" || p === "tmrw") return addDays(today, 1);
  const inDays = p.match(/^in (\d+) (day|week)s?$/);
  if (inDays)
    return addDays(today, Number(inDays[1]) * (inDays[2] === "week" ? 7 : 1));
  const wd = p.match(/^(next )?([a-z]+)$/);
  if (wd && wd[2] in WEEKDAYS) {
    // "fri" is the coming Friday (today if it is Friday); "next fri" is never today.
    const ahead = (WEEKDAYS[wd[2]] - weekdayOf(today) + 7) % 7;
    return addDays(today, ahead === 0 && wd[1] ? 7 : ahead);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(p)) return p;
  const year = Number(today.slice(0, 4));
  const build = (m: number, d: number) => {
    if (m < 1 || m > 12 || d < 1 || d > 31) return undefined;
    const date = new Date(Date.UTC(year, m - 1, d));
    if (date.getUTCMonth() !== m - 1) return undefined;
    const key = `${year}-${pad(m)}-${pad(d)}`;
    return key < today ? `${year + 1}-${pad(m)}-${pad(d)}` : key; // passed: next year
  };
  const dm = p.match(/^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)$/);
  if (dm && dm[2] in MONTHS) return build(MONTHS[dm[2]], Number(dm[1]));
  const md = p.match(/^([a-z]+) (\d{1,2})(?:st|nd|rd|th)?$/);
  if (md && md[1] in MONTHS) return build(MONTHS[md[1]], Number(md[2]));
  const numeric = p.match(/^(\d{1,2})[./](\d{1,2})\.?$/); // day first, as in Germany
  if (numeric) return build(Number(numeric[2]), Number(numeric[1]));
  return undefined;
}

function timeFrom(phrase: string): string | undefined {
  const p = phrase
    .toLowerCase()
    .replace(/^at\s+/, "")
    .replace(/\s+/g, "");
  if (p === "noon") return "12:00";
  if (p === "midnight") return "00:00";
  const m = p.match(/^(\d{1,2})(?::(\d{2}))?(am|pm)?$/);
  if (!m) return undefined;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (min > 59) return undefined;
  if (m[3]) {
    if (h < 1 || h > 12) return undefined;
    if (m[3] === "pm" && h < 12) h += 12;
    if (m[3] === "am" && h === 12) h = 0;
  }
  if (h > 23) return undefined;
  return `${pad(h)}:${pad(min)}`;
}

function minutesFrom(phrase: string): number | undefined {
  const p = phrase.toLowerCase().replace(/^for\s+/, "");
  const hours = p.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?)/);
  const mins = p.match(/(\d{1,3})\s*(?:m|min|mins|minutes?)\b/);
  const total = Math.round(
    (hours ? Number(hours[1]) * 60 : 0) + (mins ? Number(mins[1]) : 0),
  );
  return total >= 5 && total <= 24 * 60 ? total : undefined;
}

export function parseQuick(
  text: string,
  today: string,
  ignored: string[] = [],
): Parsed {
  const out: Parsed = { title: text, phrases: {} };
  let rest = text;
  const skip = new Set(ignored.map((s) => s.toLowerCase()));
  const take = (pattern: string, use: (phrase: string) => boolean) => {
    const re = new RegExp(`${START}(?:${pattern})${END}`, "gi");
    for (const match of rest.matchAll(re)) {
      if (skip.has(match[0].toLowerCase())) continue;
      if (use(match[0])) {
        rest =
          rest.slice(0, match.index) +
          " " +
          rest.slice(match.index! + match[0].length);
        return;
      }
    }
  };
  // "by <day> [time]" is a deadline; read it before plain days and times.
  take(`by\\s+(?:${DAY_PATTERN})(?:\\s+(?:${TIME_PATTERN}))?`, (phrase) => {
    const words = phrase.replace(/^by\s+/i, "");
    const time = words.match(new RegExp(`\\s+(?:${TIME_PATTERN})$`, "i"));
    const dayText = time ? words.slice(0, time.index) : words;
    const day = dayFrom(dayText, today);
    if (!day) return false;
    out.dueDay = day;
    if (time) out.dueTime = timeFrom(time[0].trim());
    out.phrases.due = phrase;
    return true;
  });
  take(DAY_PATTERN, (phrase) => {
    const day = dayFrom(phrase, today);
    if (!day) return false;
    out.day = day;
    out.phrases.day = phrase;
    return true;
  });
  take(TIME_PATTERN, (phrase) => {
    const time = timeFrom(phrase);
    if (!time) return false;
    out.time = time;
    out.phrases.time = phrase;
    return true;
  });
  take(LENGTH_PATTERN, (phrase) => {
    const minutes = minutesFrom(phrase);
    if (!minutes) return false;
    out.minutes = minutes;
    out.phrases.minutes = phrase;
    return true;
  });
  out.title = rest
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();
  return out;
}
