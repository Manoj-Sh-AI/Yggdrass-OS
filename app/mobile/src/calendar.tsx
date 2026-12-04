import { useState } from "react";
import { Alert, Text, View } from "react-native";
import { api } from "./api";
import { addDays, dayKey, wallClock, zonedInstant } from "./dates";
import { Button, ErrorText, Field, Panel, Sheet, styles } from "./ui";
import { FolderPicker } from "./folder-picker";
import { useWorkspace } from "./workspace";
import type { DateItem, TimedItem } from "./types";
import type { Draft } from "./quick-add";

/** The clock time `minutes` after `time` (HH:mm), within the day. */
function endClock(time: string, minutes: number) {
  const [h, m] = time.split(":").map(Number);
  const total = Math.min(h * 60 + m + minutes, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export type Selection =
  | { type: "date"; item: DateItem }
  | { type: "event" | "availability"; item: TimedItem };
export function EventEditor({
  day,
  selection,
  onClose,
  onSaved,
  draft,
}: {
  day: string;
  selection: Selection | null;
  /** What quick add held when "More details" was tapped. */
  draft?: Draft;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { timezone } = useWorkspace();
  const [kind, setKind] = useState<"date" | "event" | "availability">(
    selection?.type || "event",
  );
  const item = selection?.item;
  const [folder, setFolder] = useState(
    selection?.type === "event"
      ? selection.item.area || "cross"
      : draft?.folder || "cross",
  );
  const [answer, setAnswer] = useState("");
  const [title, setTitle] = useState(item?.title || draft?.title || "");
  const [description, setDescription] = useState(
    item?.description || draft?.description || "",
  );
  const [date, setDate] = useState(
    selection?.type === "date"
      ? selection.item.starts_on
      : selection
        ? dayKey(new Date(selection.item.starts_at), timezone)
        : day,
  );
  const [lastDay, setLastDay] = useState(
    selection?.type === "date" ? addDays(selection.item.ends_before, -1) : day,
  );
  const [start, setStart] = useState(
    selection && selection.type !== "date"
      ? wallClock(selection.item.starts_at, timezone)
      : draft?.time || "09:00",
  );
  const [end, setEnd] = useState(
    selection && selection.type !== "date"
      ? wallClock(selection.item.ends_at, timezone)
      : draft?.time
        ? endClock(draft.time, draft.minutes)
        : "10:00",
  );
  const [busy, setBusy] = useState(false);
  const [endDate, setEndDate] = useState(
    selection && selection.type !== "date"
      ? dayKey(new Date(selection.item.ends_at), timezone)
      : day,
  );
  const [error, setError] = useState("");
  async function save() {
    setBusy(true);
    setError("");
    try {
      if (!title.trim()) throw new Error("Add a title.");
      if (kind === "date")
        await api.time(
          selection ? "date_item.update" : "date_item.create",
          {
            title,
            description,
            kind: selection?.type === "date" ? selection.item.kind : "event",
            starts_on: date,
            ends_before: addDays(lastDay, 1),
          },
          item?.id,
          item?.version,
        );
      else {
        const instant = (
          which: "starts_at" | "ends_at",
          day: string,
          time: string,
        ) => {
          const previous =
            selection && selection.type !== "date"
              ? selection.item[which]
              : null;
          return previous &&
            dayKey(new Date(previous), timezone) === day &&
            wallClock(previous, timezone) === time
            ? previous
            : zonedInstant(day, time, timezone);
        };
        const data = {
          title,
          description,
          start: instant("starts_at", date, start),
          end: instant("ends_at", endDate, end),
          timezone,
        };
        if (kind === "event")
          await api.plan(
            selection ? "event.update" : "event.create",
            { ...data, area: folder },
            item?.id,
            item?.version,
          );
        else
          await api.time(
            selection ? "availability.update" : "availability.create",
            data,
            item?.id,
            item?.version,
          );
      }
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save this item.");
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    setError("");
    try {
      if (!selection) return;
      if (kind === "event")
        await api.plan("event.remove", {}, item!.id, item!.version);
      else
        await api.time(
          kind === "date" ? "date_item.remove" : "availability.remove",
          {},
          item!.id,
          item!.version,
        );
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove this item.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet
      visible
      title={selection ? "Calendar item" : "Add to calendar"}
      onClose={onClose}
    >
      {selection?.type === "event" &&
        Date.parse(selection.item.ends_at) <= Date.now() && (
          // A past event waits for Manoj's answer (yellow in the calendar until then). It goes
          // into the outcome trail, so the daily log and journal see it (2026-11-29).
          <Panel>
            <Text style={styles.text}>How did it go?</Text>
            {answer ? (
              <Text style={styles.subtitle}>{answer}</Text>
            ) : (
              <View style={styles.row}>
                {(["completed", "not_done"] as const).map((outcome) => (
                  <Button
                    key={outcome}
                    title={outcome === "completed" ? "Completed" : "Not done"}
                    icon={outcome === "completed" ? "check" : "x"}
                    primary={outcome === "completed"}
                    onPress={() =>
                      void api
                        .plan("outcome.record", {
                          item_kind: "event",
                          item_id: selection.item.id,
                          occurrence: dayKey(
                            new Date(selection.item.starts_at),
                            timezone,
                          ),
                          outcome,
                        })
                        .then(() => {
                          setAnswer(
                            outcome === "completed"
                              ? "Marked as completed."
                              : "Marked as not done.",
                          );
                          onSaved();
                        })
                        .catch((e) =>
                          setError(
                            e instanceof Error
                              ? e.message
                              : "Could not save the answer.",
                          ),
                        )
                    }
                  />
                ))}
              </View>
            )}
          </Panel>
        )}
      {!selection && (
        <View style={styles.row}>
          {(["date", "event", "availability"] as const).map((k) => (
            <Button
              key={k}
              title={
                {
                  date: "All day",
                  event: "Appointment",
                  availability: "Availability",
                }[k]
              }
              primary={kind === k}
              onPress={() => setKind(k)}
            />
          ))}
        </View>
      )}
      <Field label="Title" value={title} onChangeText={setTitle} />
      {kind === "event" && <FolderPicker value={folder} onChange={setFolder} />}
      <Field
        label="Details"
        value={description}
        onChangeText={setDescription}
        multiline
      />
      <Field
        label="Date (YYYY-MM-DD)"
        value={date}
        onChangeText={(value) => {
          if (lastDay === date) setLastDay(value);
          if (endDate === date) setEndDate(value);
          setDate(value);
        }}
      />
      {kind === "date" ? (
        <Field
          label="Last day (inclusive)"
          value={lastDay}
          onChangeText={setLastDay}
        />
      ) : (
        <>
          <Text style={styles.subtitle}>Times in {timezone}</Text>
          <Field label="Start (HH:mm)" value={start} onChangeText={setStart} />
          <Field
            label="End date (YYYY-MM-DD)"
            value={endDate}
            onChangeText={setEndDate}
          />
          <Field label="End (HH:mm)" value={end} onChangeText={setEnd} />
        </>
      )}
      <ErrorText message={error} />
      <Button
        title={busy ? "Saving…" : "Save calendar item"}
        disabled={busy}
        primary
        onPress={() => void save()}
      />
      {selection && (
        <Button
          title="Remove calendar item"
          disabled={busy}
          onPress={() =>
            Alert.alert("Remove this item?", title, [
              { text: "Keep", style: "cancel" },
              {
                text: "Remove",
                style: "destructive",
                onPress: () => void remove(),
              },
            ])
          }
        />
      )}
    </Sheet>
  );
}

export { Calendar } from "./calendar-screen";
