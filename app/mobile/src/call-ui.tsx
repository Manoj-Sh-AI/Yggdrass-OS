import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type React from "react";
import { Feather } from "@expo/vector-icons";
import {
  AppState,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  View,
} from "react-native";
import { color, kind, radius, space, text, touchMin, weight } from "./tokens";
import {
  callApi,
  callCommand,
  isStartCall,
  type Call,
  type CallPreferences,
  type CallSnapshot,
} from "./call-api";
import { VoiceTransport, type Access } from "./voice-transport";
import { Button, ErrorText, Field, Panel, Sheet, colors, styles } from "./ui";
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
  /** A call about what was missed (Call Back). */
  callBack: () => Promise<void>;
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
  async function join(path: string, data: object = {}) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const value = await callCommand<Call & Access>(path, data);
      ringer.clearMissed(); // he called back or answered: the missed count starts over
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
      if (url === "yggdras://calls/callback") {
        // Call Back on the missed-call notification (2026-12-02): a call that opens with
        // what he missed.
        await join("", { callback: true });
        return;
      }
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
        callBack: () => join("", { callback: true }),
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

const CALL_LOOK: Record<
  string,
  {
    label: string;
    icon: React.ComponentProps<typeof Feather>["name"];
    tone?: string;
  }
> = {
  answered: { label: "Answered", icon: "phone-incoming" },
  ended: { label: "Answered", icon: "phone-incoming" },
  completed: { label: "Answered", icon: "phone-incoming" },
  missed: { label: "Missed", icon: "phone-missed", tone: color.danger },
  expired: { label: "Missed", icon: "phone-missed", tone: color.danger },
  declined: { label: "Declined", icon: "phone-off" },
  ringing: { label: "Ringing", icon: "phone-call" },
  failed: { label: "Failed", icon: "alert-circle", tone: color.danger },
};

/**
 * Calls, like a phone's Recents (Manoj, 2026-12-04: "the calls page just looks stupid"):
 * one big Call Yggdras, "call me in …" in a tap, the recent calls with what each was about,
 * and every setting behind the gear. Pull down to refresh.
 */
export function Calls() {
  const { snapshot, error, refresh, start, callBack, busy } = useCalls();
  const [settings, setSettings] = useState(false);
  const [localError, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const ready = !!snapshot?.capabilities.voice_ready;
  const calls = [...(snapshot?.calls || [])].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86400000).toDateString();
  const group = (c: Call) => {
    const d = new Date(c.created_at).toDateString();
    return d === today
      ? "Today"
      : d === yesterday
        ? "Yesterday"
        : new Date(c.created_at).toLocaleDateString(undefined, {
            weekday: "long",
            day: "numeric",
            month: "short",
          });
  };
  return (
    <ScrollView
      testID="calls-scroll"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={pulling}
          tintColor={colors.accent}
          colors={[color.accentInk]}
          progressBackgroundColor={colors.accent}
          onRefresh={() => {
            setPulling(true);
            void refresh().finally(() => setPulling(false));
          }}
        />
      }
    >
      <View style={[styles.row, { justifyContent: "space-between" }]}>
        <Text accessibilityRole="header" style={[styles.title, { flex: 1 }]}>
          Calls
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Call settings"
          onPress={() => setSettings(true)}
          style={{
            minWidth: touchMin,
            minHeight: touchMin,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Feather name="settings" size={22} color={colors.text} />
        </Pressable>
      </View>
      <View
        style={{
          alignItems: "center",
          gap: space(3),
          paddingVertical: space(4),
        }}
      >
        <View
          style={{
            width: space(24),
            height: space(24),
            borderRadius: radius.full,
            backgroundColor: colors.accent,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text
            style={[
              text["3xl"],
              { color: colors.ink, fontWeight: weight.semibold },
            ]}
          >
            Y
          </Text>
        </View>
        <Text style={[styles.subtitle, { textAlign: "center" }]}>
          {ready
            ? snapshot?.capabilities.simulated
              ? "Simulation service"
              : "Ready to talk"
            : "Calls are off right now"}
        </Text>
        <Button
          title="Call Yggdras"
          icon="phone"
          primary
          disabled={busy || !ready}
          onPress={() => void start()}
        />
      </View>
      <View style={{ gap: space(2) }}>
        <Text style={styles.label}>Call me in</Text>
        <View style={styles.row}>
          {[5, 15, 30, 60].map((m) => (
            <Button
              key={m}
              title={m === 60 ? "1 h" : `${m} min`}
              accessibilityLabel={`Call me in ${m} minutes`}
              onPress={() =>
                void callApi
                  .schedule({ minutes: m })
                  .then(() => {
                    const at = new Date(Date.now() + m * 60000);
                    setSaved(
                      ready
                        ? `Yggdras will call you at ${at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}.`
                        : "Saved. It rings once calls are on.",
                    );
                    setError("");
                  })
                  .catch((e) => setError(e.message))
              }
            />
          ))}
        </View>
      </View>
      <ErrorText message={error || localError} />
      {saved && (
        <Text accessibilityLiveRegion="polite" style={styles.subtitle}>
          {saved}
        </Text>
      )}
      <VoiceReviews />
      <Text style={styles.label}>Recent</Text>
      {!calls.length && (
        <Text style={styles.subtitle}>
          No calls yet. Yggdras rings 5 minutes before what you planned.
        </Text>
      )}
      {calls.map((c, i) => {
        const look = CALL_LOOK[c.state] || {
          label: c.state,
          icon: "phone" as const,
        };
        const heading = group(c);
        const missed = look.label === "Missed";
        return (
          <View key={c.id} style={{ gap: space(2) }}>
            {(i === 0 || group(calls[i - 1]) !== heading) && (
              <Text style={[styles.subtitle, { marginTop: space(2) }]}>
                {heading}
              </Text>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${look.label} call, ${c.reason || "Check-in"}`}
              accessibilityState={{ expanded: open === c.id }}
              onPress={() => setOpen(open === c.id ? null : c.id)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: space(3),
                minHeight: space(16),
                paddingHorizontal: space(3),
                borderRadius: radius.xl,
                borderWidth: 1,
                borderColor: colors.glassBorder,
                backgroundColor: colors.glass,
              }}
            >
              <Feather
                name={look.icon}
                size={20}
                color={look.tone || kind.call}
              />
              <View
                style={{
                  flex: 1,
                  paddingVertical: space(2.5),
                  gap: space(0.5),
                }}
              >
                <Text numberOfLines={1} style={styles.text}>
                  {c.reason || "Check-in"}
                </Text>
                <Text
                  style={[
                    styles.subtitle,
                    look.tone ? { color: look.tone } : null,
                  ]}
                >
                  {look.label}
                  {c.simulated ? " · simulation" : ""} ·{" "}
                  {new Date(c.created_at).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                    hourCycle: "h23",
                  })}
                </Text>
                {open === c.id && (
                  <Text style={[styles.subtitle, { color: colors.text }]}>
                    {c.summary || "No summary for this call."}
                  </Text>
                )}
              </View>
              {missed && ready && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Call back"
                  disabled={busy}
                  onPress={() => void callBack()}
                  style={{
                    minWidth: touchMin,
                    minHeight: touchMin,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Feather name="phone" size={20} color={colors.accent} />
                </Pressable>
              )}
            </Pressable>
          </View>
        );
      })}
      <CallSettings
        visible={settings}
        onClose={() => setSettings(false)}
        pushReady={!!snapshot?.capabilities.push_ready}
      />
    </ScrollView>
  );
}

/** Everything about how and when calls ring, behind the gear. */
function CallSettings({
  visible,
  onClose,
  pushReady,
}: {
  visible: boolean;
  onClose: () => void;
  pushReady: boolean;
}) {
  const [preferences, setPreferences] = useState<CallPreferences | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [ringing, setRinging] = useState<boolean | null>(null);
  useEffect(() => {
    void ringer.enabled().then(setRinging);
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
      setSaved("Call settings saved.");
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Try again.");
    }
  }
  const toggle = (
    label: string,
    value: boolean,
    onChange: (v: boolean) => void,
    disabled = false,
  ) => (
    <View
      key={label}
      style={[
        styles.row,
        { justifyContent: "space-between", flexWrap: "nowrap" },
      ]}
    >
      <Text style={[styles.text, { flex: 1 }]}>{label}</Text>
      <Switch
        accessibilityLabel={label}
        value={value}
        disabled={disabled}
        trackColor={{ true: colors.accent, false: colors.buttonBorder }}
        thumbColor={colors.text}
        onValueChange={onChange}
      />
    </View>
  );
  return (
    <Sheet visible={visible} title="Call settings" onClose={onClose}>
      <Panel>
        <Text style={styles.label}>This phone</Text>
        {toggle(
          "Ring this phone for calls",
          ringing === true,
          (on) =>
            void (on ? ringer.register() : ringer.disable())
              .then(() => {
                setRinging(on);
                setSaved(
                  on
                    ? "This phone will ring for calls."
                    : "This phone will not ring.",
                );
              })
              .catch((e) => setError(e.message)),
          ringing === null || (!ringing && !pushReady),
        )}
        <SessionNotice expiresAt={session()?.expires_at} />
        <Text style={styles.subtitle}>
          Rings with sound only when the ring and notification volumes are up;
          otherwise it vibrates.
        </Text>
        <Button
          title="Show calls over the lock screen"
          icon="smartphone"
          onPress={() => ringer.fullScreenSettings()}
        />
      </Panel>
      {preferences && (
        <Panel>
          <Text style={styles.label}>Yggdras calls you for</Text>
          {(
            [
              ["scheduled", "Scheduled calls"],
              ["calendar_starts", "Calendar starts"],
              ["calendar_ends", "Calendar ends"],
              ["routines", "Routine times"],
              ["tasks", "Task deadlines"],
            ] as const
          ).map(([key, label]) =>
            toggle(label, preferences[key], (v) =>
              setPreferences((p) => p && { ...p, [key]: v }),
            ),
          )}
          <Field
            label="Call timezone"
            value={preferences.timezone}
            onChangeText={(v) =>
              setPreferences((p) => p && { ...p, timezone: v })
            }
          />
          <Button
            title="Save call settings"
            primary
            onPress={() => void save()}
          />
        </Panel>
      )}
      <ErrorText message={error} />
      {saved && (
        <Text accessibilityLiveRegion="polite" style={styles.subtitle}>
          {saved}
        </Text>
      )}
    </Sheet>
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
