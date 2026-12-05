import { Text, View } from "react-native";
import { request } from "./api";
import { useStore } from "./store";
import { space } from "./tokens";
import { ErrorText, Loading, Page, Panel, colors, styles } from "./ui";

/**
 * Activity (Phase 4, observability): what Yggdras did, what it cost, what failed. Read-only,
 * from GET /v1/activity. Only what was recorded: pipeline runs carry a cost, phone chat runs
 * carry tokens, nothing is estimated. Never message text or note content: names, counts,
 * durations, times and a short error line. Times are in the phone's own time zone.
 */
export type ActivityGroup = {
  kind: "source" | "skill" | "agent";
  name: string;
  runs: number;
  failures: number;
  median_ms: number | null;
  last_run: string;
};
export type Activity = {
  day_start: string;
  since: string;
  days: number;
  cost_usd: { today: number; window: number };
  tokens: { today: number; window: number };
  calls: {
    today: number;
    answered_today: number;
    window: number;
    answered_window: number;
  };
  groups: ActivityGroup[];
  failures: { at: string; kind: string; name: string; error: string }[];
};

export const DAYS = 7;
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const KINDS = { source: "Requests", agent: "Chat agents", skill: "Skills" };

/** The phone's local midnight, as an instant the server can compare with. */
export function dayStart(now = new Date()) {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  return midnight.toISOString();
}

export function money(usd: number) {
  if (usd <= 0) return "$0.00";
  return usd < 0.01 ? "<$0.01" : `$${usd.toFixed(2)}`;
}

export function took(ms: number | null) {
  if (ms === null) return "–";
  if (ms < 1000) return `${ms} ms`;
  const seconds = ms / 1000;
  return seconds < 60
    ? `${seconds.toFixed(1)} s`
    : `${Math.round(seconds / 60)} min`;
}

/** "14:05" today, "3 Dec 14:05" before: the phone's own clock and time zone. */
export function when(iso: string, now = new Date()) {
  const at = new Date(iso);
  const clock = `${String(at.getHours()).padStart(2, "0")}:${String(
    at.getMinutes(),
  ).padStart(2, "0")}`;
  return at.toDateString() === now.toDateString()
    ? clock
    : `${at.getDate()} ${MONTHS[at.getMonth()]} ${clock}`;
}

const tokens = (n: number) => `${n.toLocaleString("en-US")} tokens`;

function Figure({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <View style={{ flex: 1, gap: space(1) }}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.text}>{value}</Text>
      {hint ? <Text style={styles.subtitle}>{hint}</Text> : null}
    </View>
  );
}

function Row({ title, detail }: { title: string; detail: string }) {
  return (
    <View
      style={{
        gap: space(0.5),
        paddingTop: space(2),
        borderTopWidth: 1,
        borderTopColor: colors.line,
      }}
    >
      <Text style={styles.text}>{title}</Text>
      <Text style={styles.subtitle}>{detail}</Text>
    </View>
  );
}

export function ActivityScreen({ active }: { active: boolean }) {
  const start = dayStart();
  const { data, loading, error } = useStore<Activity>(
    `activity:${start}`,
    () =>
      request<Activity>(
        `activity?day_start=${encodeURIComponent(start)}&days=${DAYS}`,
      ),
    { active, maxAge: 60000 },
  );
  return (
    <Page title="Activity" subtitle={`Today and the last ${DAYS} days`}>
      <ErrorText message={error} />
      {loading && <Loading />}
      {data && (
        <>
          <Panel>
            <Text style={styles.label}>Model cost</Text>
            <View style={{ flexDirection: "row", gap: space(3) }}>
              <Figure
                label="Today"
                value={money(data.cost_usd.today)}
                hint={tokens(data.tokens.today)}
              />
              <Figure
                label={`Last ${data.days} days`}
                value={money(data.cost_usd.window)}
                hint={tokens(data.tokens.window)}
              />
            </View>
            <Text style={styles.subtitle}>
              Cost as recorded by requests; chat runs record tokens only.
            </Text>
          </Panel>
          <Panel>
            <Text style={styles.label}>Calls</Text>
            <View style={{ flexDirection: "row", gap: space(3) }}>
              <Figure
                label="Today"
                value={String(data.calls.today)}
                hint={`${data.calls.answered_today} answered`}
              />
              <Figure
                label={`Last ${data.days} days`}
                value={String(data.calls.window)}
                hint={`${data.calls.answered_window} answered`}
              />
            </View>
          </Panel>
          {(["source", "agent", "skill"] as const).map((kind) => {
            const groups = data.groups.filter((g) => g.kind === kind);
            if (!groups.length) return null;
            return (
              <Panel key={kind}>
                <Text style={styles.label}>{KINDS[kind]}</Text>
                {groups.map((g) => (
                  <Row
                    key={g.name}
                    title={g.name}
                    detail={[
                      `${g.runs} run${g.runs === 1 ? "" : "s"}`,
                      `${g.failures} failed`,
                      `median ${took(g.median_ms)}`,
                      `last ${when(g.last_run)}`,
                    ].join(" · ")}
                  />
                ))}
              </Panel>
            );
          })}
          <Panel>
            <Text style={styles.label}>Recent failures</Text>
            {data.failures.length ? (
              data.failures.map((f, index) => (
                <Row
                  key={`${f.at}-${index}`}
                  title={`${when(f.at)} · ${f.name}`}
                  detail={f.error || "No error recorded."}
                />
              ))
            ) : (
              <Text style={styles.subtitle}>Nothing failed.</Text>
            )}
          </Panel>
          {!data.groups.length && (
            <Text style={styles.subtitle}>
              No runs in the last {data.days} days.
            </Text>
          )}
        </>
      )}
    </Page>
  );
}
