import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AppState, Linking, Switch, Text, View } from "react-native";
import {
  callApi,
  callCommand,
  isStartCall,
  type Call,
  type CallPreferences,
  type CallSnapshot,
} from "./call-api";
import { VoiceTransport, type Access } from "./voice-transport";
import {
  Button,
  ErrorText,
  Field,
  Page,
  Panel,
  Sheet,
  colors,
  styles,
} from "./ui";
import { VoiceReviews } from "./voice-reviews";
import { CallScreen } from "./call-screen";
import {
  MobileError,
  onSessionExpired,
  onSessionChanged,
  session,
} from "./api";
import { ringer } from "./calls";

type Context = {
  snapshot: CallSnapshot | null;
  error: string;
  refresh: () => Promise<void>;
  start: () => Promise<void>;
  state: string;
  busy: boolean;
  /** A call is ringing, connecting or in progress: nothing may restart the app. */
  callBusy: boolean;
};
const Context = createContext<Context | null>(null);
export const useCalls = () => useContext(Context)!;
export function CallProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<CallSnapshot | null>(null);
  const [ringing, setRinging] = useState<Call | null>(null);
  const [active, setActive] = useState<Call | null>(null);
  const current = useRef<Call | null>(null);
  const [state, setState] = useState("idle");
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [busy, setBusy] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(false);
  // Start / Remove from the call screen (2026-11-29): what the tap did, and a two-tap
  // guard on Remove (it deletes the event and has no undo).
  const [outcome, setOutcome] = useState<{ id: string; text: string } | null>(
    null,
  );
  const [removeArmed, setRemoveArmed] = useState<string | null>(null);
  // Development builds only: yggdras://design/call-incoming or .../call-active opens the
  // call screen with sample data, for design review without a live call (2026-11-29).
  const [preview, setPreview] = useState<"incoming" | "active" | null>(null);
  const [previewOutcome, setPreviewOutcome] = useState<string | undefined>();
  useEffect(() => {
    if (!__DEV__) return;
    const open = (url: string | null) => {
      const m = url?.match(/^yggdras:\/\/design\/call-(incoming|active)$/);
      if (m) {
        setPreviewOutcome(undefined);
        setPreview(m[1] as "incoming" | "active");
      }
    };
    const sub = Linking.addEventListener("url", (e) => open(e.url));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!removeArmed) return;
    const timer = setTimeout(() => setRemoveArmed(null), 4000);
    return () => clearTimeout(timer);
  }, [removeArmed]);
  const transport = useRef(new VoiceTransport());
  const live = useRef(true);
  // When the open call was answered, for the call screen's timer.
  const answeredAt = useRef<number | null>(null);
  const answeredId = active?.state === "answered" ? active.id : null;
  if (answeredId && answeredAt.current === null)
    answeredAt.current = Date.now();
  if (!answeredId) answeredAt.current = null;
  const busyRef = useRef(false);
  const reports = useRef(Promise.resolve());
  async function refresh() {
    try {
      const data = await callApi.snapshot();
      if (!live.current) return;
      setSnapshot(data);
      setPollError("");
      setRinging(
        data.calls.find(
          (c) => c.state === "ringing" && Date.parse(c.expires_at) > Date.now(),
        ) || null,
      );
      if (current.current) {
        const next = data.calls.find((c) => c.id === current.current!.id);
        if (!next || next.state !== "answered") {
          await transport.current.close();
          current.current = null;
          setActive(null);
          setState("idle");
        } else {
          current.current = next;
          setActive(next);
        }
      }
    } catch (e) {
      if (live.current)
        setPollError(e instanceof Error ? e.message : "Calls are unavailable.");
    }
  }
  function report(value: string) {
    setState(value);
    const task = reports.current
      .catch(() => {})
      .then(async () => {
        if (
          !current.current ||
          !["connected", "reconnecting", "failed", "ended"].includes(value)
        )
          return;
        const c = current.current;
        try {
          const next = await callCommand<Call>(`/${c.id}/media`, {
            version: c.version,
            state: value,
          });
          current.current = next;
          setActive(next);
        } catch {
          await refresh();
        }
      });
    reports.current = task;
    return task;
  }
  async function join(path: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const value = await callCommand<Call & Access>(path);
      current.current = value;
      setActive(value);
      setRinging(null);
      await ringer.stop(value.id);
      await transport.current.connect(value, (s) => {
        void report(s);
      });
    } catch (e) {
      setError(
        e instanceof MobileError && e.status === 409 && path.endsWith("/answer")
          ? ""
          : e instanceof Error
            ? e.message
            : "Could not connect.",
      );
      if (current.current) await report("failed");
    } finally {
      busyRef.current = false;
      setBusy(false);
      await refresh();
    }
  }
  useEffect(() => {
    live.current = true;
    void refresh();
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void refresh();
    }, 2500);
    const app = AppState.addEventListener("change", (value) => {
      if (value === "active") void refresh();
    });
    async function link(url: string | null) {
      const match = url?.match(
        /^yggdras:\/\/calls\/([a-f0-9-]{36})\?action=(answer|decline)$/i,
      );
      if (!match) return;
      try {
        const data = await callApi.snapshot();
        const call = data.calls.find((c) => c.id === match[1]);
        if (
          !call ||
          call.state !== "ringing" ||
          Date.parse(call.expires_at) <= Date.now()
        ) {
          await ringer.stop(match[1]);
          return;
        }
        if (match[2] === "answer") await join(`/${call.id}/answer`);
        else {
          await callCommand(`/${call.id}/decline`);
          await ringer.stop(call.id);
          await refresh();
        }
      } catch (e) {
        setError(
          e instanceof Error ? e.message : "This call is no longer available.",
        );
      }
    }
    const links = Linking.addEventListener("url", (e) => {
      void link(e.url);
    });
    void Linking.getInitialURL().then(link);
    const expired = onSessionExpired(() => {
      void transport.current.close();
      current.current = null;
      setActive(null);
      setRinging(null);
      setState("idle");
    });
    const changed = onSessionChanged(() => {
      void ringer.reconcile().catch(() => {});
      void refresh();
    });
    const stop = ringer.listen((url) => {
      if (url) void link(url);
      else void refresh();
    });
    return () => {
      live.current = false;
      clearInterval(timer);
      app.remove();
      links.remove();
      stop();
      expired();
      changed();
      void transport.current.close();
    };
  }, []);
  useEffect(() => {
    if (!ringing) return;
    // Rings until answered, declined, expired or answered on another device: each of
    // those clears `ringing`, and the cleanup stops the chime and the notification.
    if (!ringing.simulated) ringer.ringInApp(ringing.id, ringing.expires_at);
    const timer = setTimeout(
      () => setRinging(null),
      Math.max(0, Date.parse(ringing.expires_at) - Date.now()),
    );
    return () => {
      clearTimeout(timer);
      void ringer.stop(ringing.id).catch(() => {});
    };
  }, [ringing?.id, ringing?.expires_at]);
  useEffect(() => {
    // The call (and only the call screen) may show over the lock screen while it is answered.
    if (!answeredId) {
      ringer.overLockScreen(false);
      return;
    }
    ringer.overLockScreen(true);
    return () => ringer.overLockScreen(false);
  }, [answeredId]);
  async function end() {
    await report("ended");
    await transport.current.close();
    current.current = null;
    setActive(null);
    setState("idle");
    await refresh();
  }
  return (
    <Context.Provider
      value={{
        snapshot,
        error: error || pollError,
        refresh,
        start: () => join(""),
        state,
        busy,
        callBusy: !!ringing || !!active || busy || state !== "idle",
      }}
    >
      {children}
      <Sheet
        visible={!!error && !ringing && active?.state !== "answered"}
        title="Call interrupted"
        onClose={() => setError("")}
      >
        <ErrorText message={error} />
        <Button title="Dismiss" onPress={() => setError("")} />
      </Sheet>
      <CallScreen
        visible={!!ringing}
        heading="Incoming call"
        reason={
          ringing?.simulated
            ? "Silent simulation · no live voice"
            : ringing?.reason || "Yggdras check-in"
        }
        status="Ringing"
        error={error}
        controls={[
          {
            label: "Decline",
            icon: "phone-off",
            tone: "plain",
            onPress: () =>
              void callCommand(`/${ringing!.id}/decline`)
                .then(() => ringer.stop(ringing!.id))
                .then(refresh),
          },
          {
            label: "Answer",
            icon: "phone",
            tone: "accept",
            disabled: busy,
            onPress: () => void join(`/${ringing!.id}/answer`),
          },
        ]}
      />
      <CallScreen
        visible={!ringing && !!active && active.state === "answered"}
        heading="On call"
        reason={active?.reason || "Yggdras"}
        status={
          state === "simulated"
            ? "Simulation · no microphone or paid services"
            : state.replace(/_/g, " ")
        }
        since={answeredAt.current ?? undefined}
        error={error}
        outcome={active && outcome?.id === active.id ? outcome.text : undefined}
        actions={
          active && isStartCall(active.reason)
            ? [
                {
                  label: "Start",
                  icon: "play",
                  primary: true,
                  onPress: () =>
                    void callCommand<ReminderResult>(`/${active.id}/reminder`, {
                      action: "start",
                    })
                      .then((r) =>
                        setOutcome({
                          id: active.id,
                          text: r.started === false ? "Noted" : "Started",
                        }),
                      )
                      .catch((e) => setError(e.message)),
                },
                {
                  label:
                    removeArmed === active.id
                      ? "Tap again to remove"
                      : "Remove",
                  icon: "trash-2",
                  onPress: () => {
                    if (removeArmed !== active.id)
                      return setRemoveArmed(active.id);
                    setRemoveArmed(null);
                    void callCommand<ReminderResult>(`/${active.id}/reminder`, {
                      action: "remove",
                    })
                      .then((r) =>
                        r.removed === false
                          ? setError(r.note || "It could not be removed.")
                          : setOutcome({ id: active.id, text: "Removed" }),
                      )
                      .catch((e) => setError(e.message));
                  },
                },
              ]
            : []
        }
        controls={[
          {
            label: muted ? "Unmute" : "Mute",
            icon: muted ? "mic-off" : "mic",
            active: muted,
            disabled: state === "simulated",
            onPress: () =>
              void transport.current
                .mute(!muted)
                .then(() => setMuted(!muted))
                .catch(() => setError("Microphone could not be changed.")),
          },
          {
            label: speaker ? "Speaker" : "Earpiece",
            icon: speaker ? "volume-2" : "phone",
            active: speaker,
            disabled: state === "simulated",
            onPress: () =>
              void transport.current
                .speaker(!speaker)
                .then(() => setSpeaker(!speaker))
                .catch(() => setError("That audio output is unavailable.")),
          },
          {
            label: "End",
            icon: "phone-off",
            tone: "end",
            onPress: () => void end(),
          },
        ]}
      />
      {__DEV__ && preview && (
        <CallScreen
          visible
          heading={preview === "incoming" ? "Incoming call" : "On call"}
          reason="Swim session · starts 09:30"
          status={preview === "incoming" ? "Ringing" : "Listening"}
          since={preview === "active" ? Date.now() - 42000 : undefined}
          outcome={previewOutcome}
          actions={
            preview === "active"
              ? [
                  {
                    label: "Start",
                    icon: "play",
                    primary: true,
                    onPress: () => setPreviewOutcome("Started"),
                  },
                  {
                    label:
                      removeArmed === "preview"
                        ? "Tap again to remove"
                        : "Remove",
                    icon: "trash-2",
                    onPress: () =>
                      removeArmed === "preview"
                        ? setPreviewOutcome("Removed")
                        : setRemoveArmed("preview"),
                  },
                ]
              : []
          }
          controls={
            preview === "incoming"
              ? [
                  {
                    label: "Decline",
                    icon: "phone-off",
                    tone: "plain",
                    onPress: () => setPreview(null),
                  },
                  {
                    label: "Answer",
                    icon: "phone",
                    tone: "accept",
                    onPress: () => setPreview("active"),
                  },
                ]
              : [
                  { label: "Mute", icon: "mic", onPress: () => {} },
                  { label: "Earpiece", icon: "phone", onPress: () => {} },
                  {
                    label: "End",
                    icon: "phone-off",
                    tone: "end",
                    onPress: () => setPreview(null),
                  },
                ]
          }
        />
      )}
    </Context.Provider>
  );
}

export function Calls() {
  const { snapshot, error, refresh, start, busy } = useCalls();
  const [preferences, setPreferences] = useState<CallPreferences | null>(null);
  const [localError, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [snooze, setSnooze] = useState("5");
  const [ringing, setRinging] = useState<boolean | null>(null);
  useEffect(() => {
    void ringer.enabled().then(setRinging);
  }, []);
  useEffect(() => {
    void callApi
      .preferences()
      .then(setPreferences)
      .catch((e) => setError(e.message));
  }, []);
  async function save() {
    if (!preferences) return;
    try {
      await callApi.savePreferences(preferences);
      setPreferences(await callApi.preferences());
      setSaved("Call preferences saved.");
      setError("");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not save. Refresh before trying again.",
      );
    }
  }
  return (
    <Page title="Calls" subtitle="One conversation, on the device you choose.">
      <Panel>
        <Text style={styles.text}>
          {snapshot?.capabilities.voice_ready
            ? snapshot.capabilities.simulated
              ? "Simulation service"
              : "Voice service ready"
            : "Live activation is off"}
        </Text>
        <Text style={styles.subtitle}>
          LiveKit and Firebase must be configured before real calls or remote
          ringing. Your local laptop must stay awake.
        </Text>
        <Button
          title="Call Yggdras"
          primary
          disabled={busy || !snapshot?.capabilities.voice_ready}
          onPress={() => void start()}
        />
        <Button title="Refresh calls" onPress={() => void refresh()} />
      </Panel>
      <Panel>
        <Text style={styles.text}>This phone</Text>
        <SessionNotice expiresAt={session()?.expires_at} />
        {/* One switch, as in iOS Settings, instead of separate Enable and Disable buttons. */}
        <View
          style={[
            styles.row,
            { justifyContent: "space-between", flexWrap: "nowrap" },
          ]}
        >
          <Text style={[styles.text, { flex: 1 }]}>
            Ring this phone for calls
          </Text>
          <Switch
            accessibilityLabel="Ring this phone for calls"
            value={ringing === true}
            disabled={
              ringing === null ||
              (!ringing && !snapshot?.capabilities.push_ready)
            }
            trackColor={{ true: colors.accent, false: colors.buttonBorder }}
            thumbColor={colors.text}
            onValueChange={(on) =>
              void (on ? ringer.register() : ringer.disable())
                .then(() => {
                  setRinging(on);
                  setSaved(
                    on
                      ? "This phone will ring for calls."
                      : "This phone will not ring.",
                  );
                })
                .catch((e) => setError(e.message))
            }
          />
        </View>
        <Button
          title="Android call display settings"
          onPress={() => ringer.fullScreenSettings()}
        />
      </Panel>
      {preferences && (
        <Panel>
          <Text style={styles.text}>Scheduled check-ins</Text>
          {(
            [
              "scheduled",
              "calendar_starts",
              "calendar_ends",
              "routines",
            ] as const
          ).map((key) => (
            <View key={key} style={styles.row}>
              <Text style={styles.text}>
                {
                  {
                    scheduled: "Scheduled calls",
                    calendar_starts: "Calendar starts",
                    calendar_ends: "Calendar ends",
                    routines: "Routine times",
                  }[key]
                }
              </Text>
              <Switch
                accessibilityLabel={key}
                trackColor={{ true: colors.accent, false: colors.buttonBorder }}
                thumbColor={colors.text}
                value={preferences[key]}
                onValueChange={(v) =>
                  setPreferences((p) => p && { ...p, [key]: v })
                }
              />
            </View>
          ))}
          <Field
            label="Call timezone"
            value={preferences.timezone}
            onChangeText={(v) =>
              setPreferences((p) => p && { ...p, timezone: v })
            }
          />
          <Field
            label="Quiet hours start (HH:mm)"
            value={preferences.quiet_start}
            onChangeText={(v) =>
              setPreferences((p) => p && { ...p, quiet_start: v })
            }
          />
          <Field
            label="Quiet hours end (HH:mm)"
            value={preferences.quiet_end}
            onChangeText={(v) =>
              setPreferences((p) => p && { ...p, quiet_end: v })
            }
          />
          <Button title="Save call preferences" onPress={() => void save()} />
          <Button
            title="Reload call preferences"
            onPress={() =>
              void callApi
                .preferences()
                .then(setPreferences)
                .catch((e) => setError(e.message))
            }
          />
          <Field
            label="Call me in minutes"
            value={snooze}
            onChangeText={setSnooze}
            keyboardType="number-pad"
          />
          <Button
            title="Schedule check-in"
            onPress={() =>
              void callApi
                .schedule({ minutes: Number(snooze) })
                .then(() =>
                  setSaved(
                    "Check-in saved. Delivery waits for live activation.",
                  ),
                )
                .catch((e) => setError(e.message))
            }
          />
        </Panel>
      )}
      <ErrorText message={error || localError} />
      {saved && (
        <Text accessibilityLiveRegion="polite" style={styles.subtitle}>
          {saved}
        </Text>
      )}
      {snapshot?.calls
        .filter((c) => c.state === "answered")
        .map((c) => (
          <Button
            key={c.id}
            title="End active call"
            onPress={() =>
              void callCommand(`/${c.id}/end`)
                .then(refresh)
                .catch((e) => setError(e.message))
            }
          />
        ))}
      <VoiceReviews />
      <Panel>
        <Text style={styles.text}>Recent calls</Text>
        {!snapshot?.calls.length && (
          <Text style={styles.subtitle}>No calls yet.</Text>
        )}
        {snapshot?.calls.map((c) => (
          <View key={c.id}>
            <Text style={styles.text}>
              {c.state}
              {c.simulated ? " · simulation" : ""}
            </Text>
            <Text style={styles.subtitle}>
              {new Date(c.created_at).toLocaleString()}
            </Text>
            {!!c.summary && <Text style={styles.subtitle}>{c.summary}</Text>}
          </View>
        ))}
      </Panel>
    </Page>
  );
}

/**
 * The phone only rings while its sign-in is valid (the backend stops pushing to a
 * device whose session expired), so say plainly until when that is.
 */
export function SessionNotice({
  expiresAt,
  now = Date.now(),
}: {
  expiresAt?: string;
  now?: number;
}) {
  const at = expiresAt ? Date.parse(expiresAt) : NaN;
  if (!Number.isFinite(at)) return null;
  const when = new Date(at).toLocaleString("en-GB", {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    day: "numeric",
    month: "short",
  });
  return (
    <Text style={styles.subtitle}>
      {at <= now
        ? "Your sign-in on this phone has expired, so it will not ring. Sign in again."
        : `Rings this phone until ${when}, when your sign-in ends. Sign in again before then to keep receiving calls.`}
    </Text>
  );
}

type ReminderResult = { started?: boolean; removed?: boolean; note?: string };
