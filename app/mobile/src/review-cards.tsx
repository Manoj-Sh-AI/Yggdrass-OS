import { Feather } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api, type Review } from "./api";
import { clock, formatDate } from "./dates";
import { color, radius, space, text, touchMin, weight } from "./tokens";
import { useWorkspace } from "./workspace";

/**
 * Cards in the chat for what Yggdras proposed (Manoj, 2026-11-29): nothing changes in his
 * tasks, calendar or second brain until he presses the button. A note: "Push to second
 * brain" / "Delete". Anything else: "Do it" / "Cancel".
 */
const KIND: Record<
  string,
  { icon: keyof typeof Feather.glyphMap; label: string }
> = {
  "note.create": { icon: "book-open", label: "Save to your second brain" },
  "skill.create": { icon: "zap", label: "Add a skill of your own" },
  "skill.improve": { icon: "trending-up", label: "Improve a skill" },
  "note.update": { icon: "edit-3", label: "Edit a note" },
  "note.remove": { icon: "trash-2", label: "Delete a note" },
  "task.create": { icon: "check-circle", label: "New task" },
  "task.update": { icon: "edit-3", label: "Change task" },
  "task.execute": { icon: "check-circle", label: "Update task progress" },
  "task.cancel": { icon: "x-circle", label: "Cancel task" },
  "event.create": { icon: "calendar", label: "New event" },
  "event.update": { icon: "calendar", label: "Change event" },
  "event.remove": { icon: "trash-2", label: "Remove event" },
  "date_item.create": { icon: "sun", label: "New all-day item" },
  "date_item.update": { icon: "sun", label: "Change all-day item" },
  "date_item.remove": { icon: "trash-2", label: "Remove all-day item" },
  "block.create": { icon: "clock", label: "Plan time for a task" },
  "block.update": { icon: "clock", label: "Move planned time" },
  "block.remove": { icon: "trash-2", label: "Remove planned time" },
};

/** What the card says the change is about, in one or two plain lines. */
export function describe(review: Review, timezone: string) {
  const { operation, data } = review.payload;
  if (operation === "note.create") {
    const body = String(data.text || "");
    const name = /^name:\s*"?([^"\n]+)"?/m.exec(body)?.[1] || "Untitled note";
    const summary =
      /## Summary\n\n([\s\S]*?)\n\n## /.exec(body)?.[1]?.trim() || "";
    return { title: name, detail: summary.slice(0, 220) };
  }
  if (operation === "skill.create") {
    const name = String(data.name || "").replace(/-/g, " ");
    const when =
      data.cadence === "scheduled" ? `Scheduled · ${data.schedule}` : "On demand";
    return {
      title: name.charAt(0).toUpperCase() + name.slice(1) || "New skill",
      detail: `${String(data.description || "")} (${when})`,
    };
  }
  if (operation === "skill.improve") {
    // The weekly improvement cycle: the skill, and the one-line lesson Manoj approves.
    const name = String(data.skill || "").replace(/-/g, " ");
    return {
      title: name.charAt(0).toUpperCase() + name.slice(1) || "A skill",
      detail: String(data.lesson || ""),
    };
  }
  if (operation === "note.update" || operation === "note.remove") {
    const lines = [
      ...((data.add as string[]) || []).map((l) => `+ ${l}`),
      ...((data.replace as { new: string }[]) || []).map((r) => `~ ${r.new}`),
      ...((data.remove as string[]) || []).map((l) => `− ${l}`),
    ];
    return {
      title: String(data.slug || "Note"),
      detail: lines.join("\n").slice(0, 220),
    };
  }
  const current = review.current || {};
  const title = String(data.title || current.title || "Untitled");
  const start = (data.start || current.starts_at) as string | undefined;
  const due = (data.due_date || current.due_date) as string | undefined;
  const detail = start
    ? `${formatDate(new Date(start), "en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: timezone })}, ${clock(start, timezone)}`
    : due
      ? `due ${due}`
      : "";
  return { title, detail };
}

export function ReviewCards({ conversationId }: { conversationId: string }) {
  const { timezone, changed } = useWorkspace();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [done, setDone] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(
    () =>
      api
        .reviews()
        .then(({ reviews: all }) =>
          setReviews(
            all.filter(
              (r) =>
                (r as Review).conversation_id === conversationId ||
                // An improvement comes from the weekly cycle, not a chat: any chat shows it.
                (!(r as Review).conversation_id &&
                  r.payload.operation === "skill.improve"),
            ),
          ),
        )
        .catch(() => {}),
    [conversationId],
  );
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [load]);

  async function decide(review: Review, decision: "accept" | "dismiss") {
    setBusy(review.id);
    setError("");
    try {
      await api.resolve(review.id, review.version, decision);
      const note = review.payload.operation === "note.create";
      setDone((d) => ({
        ...d,
        [review.id]:
          decision === "dismiss"
            ? note
              ? "Deleted. Nothing was saved."
              : "Cancelled. Nothing changed."
            : note
              ? "Saved to your second brain."
              : "Done.",
      }));
      if (decision === "accept") changed();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "That did not work. Try again.",
      );
    } finally {
      setBusy(null);
    }
  }

  const visible = reviews.filter((r) => !done[r.id]);
  const settled = reviews.filter((r) => done[r.id]);
  if (!visible.length && !settled.length) return null;
  return (
    <View style={local.stack}>
      {settled.map((r) => (
        <View key={r.id} style={local.settled} accessibilityLiveRegion="polite">
          <Feather name="check" size={16} color={color.success} />
          <Text style={local.settledText}>{done[r.id]}</Text>
        </View>
      ))}
      {visible.map((r) => {
        const kind = KIND[r.payload.operation] || {
          icon: "edit-3",
          label: "Proposed change",
        };
        const note = r.payload.operation === "note.create";
        const what = describe(r, timezone);
        return (
          <View key={r.id} style={local.card} accessible={false}>
            <View style={local.head}>
              <Feather name={kind.icon} size={18} color={color.accent} />
              <Text style={local.kind}>{kind.label}</Text>
            </View>
            <Text style={local.title} numberOfLines={2}>
              {what.title}
            </Text>
            {!!what.detail && (
              <Text style={local.detail} numberOfLines={4}>
                {what.detail}
              </Text>
            )}
            {!!r.payload.explanation && !note && (
              <Text style={local.why} numberOfLines={3}>
                {r.payload.explanation}
              </Text>
            )}
            {!!r.blocked && <Text style={local.blocked}>{r.blocked}</Text>}
            <View style={local.actions}>
              {!r.blocked && (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy === r.id}
                  onPress={() => void decide(r, "accept")}
                  style={[local.button, local.primary]}
                >
                  <Feather
                    name={note ? "upload-cloud" : "check"}
                    size={16}
                    color={color.accentInk}
                  />
                  <Text style={[local.buttonText, { color: color.accentInk }]}>
                    {busy === r.id
                      ? "Saving…"
                      : note
                        ? "Push to second brain"
                        : "Do it"}
                  </Text>
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                disabled={busy === r.id}
                onPress={() => void decide(r, "dismiss")}
                style={local.button}
              >
                <Feather
                  name={note ? "trash-2" : "x"}
                  size={16}
                  color={color.text}
                />
                <Text style={local.buttonText}>
                  {note ? "Delete" : "Cancel"}
                </Text>
              </Pressable>
            </View>
          </View>
        );
      })}
      {!!error && <Text style={local.blocked}>{error}</Text>}
    </View>
  );
}

const local = StyleSheet.create({
  stack: {
    gap: space(2),
    paddingHorizontal: space(3),
    paddingBottom: space(2),
  },
  card: {
    gap: space(2),
    padding: space(4),
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: color.accentEdge,
    backgroundColor: color.surfaceLow,
  },
  head: { flexDirection: "row", alignItems: "center", gap: space(2) },
  kind: { ...text.xs, color: color.accent, fontWeight: weight.semibold },
  title: { ...text.base, color: color.text, fontWeight: weight.semibold },
  detail: { ...text.sm, color: color.muted },
  why: { ...text.xs, color: color.muted },
  blocked: { ...text.sm, color: color.danger },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space(2),
    marginTop: space(1),
  },
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(2),
    minHeight: touchMin,
    paddingHorizontal: space(4),
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: color.buttonBorder,
    backgroundColor: color.buttonFill,
  },
  primary: { backgroundColor: color.accent, borderColor: color.accentEdge },
  buttonText: { ...text.sm, color: color.text, fontWeight: weight.medium },
  settled: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(2),
    paddingHorizontal: space(2),
    minHeight: space(8),
  },
  settledText: { ...text.sm, color: color.text },
});
