import { useEffect, useState } from "react";
import {
  Alert,
  AppState,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StatusBar,
  Text,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { api, onSessionExpired, restore, session, signIn } from "./src/api";
import { syncTimezone } from "./src/call-api";
import { CallProvider, Calls, useCalls } from "./src/call-ui";
import { useSelfUpdate } from "./src/self-update";
import { Calendar } from "./src/calendar";
import { Connectors, Skills } from "./src/catalogs";
import { ActivityScreen } from "./src/activity";
import { Chat } from "./src/chat";
import { Embedded } from "./src/embedded";
import { Scenery } from "./src/scenery";
import { Settings } from "./src/settings";
import { routinePush } from "./src/routine-push";
import { TodayScreen } from "./src/today";
import { TaskList } from "./src/task-list";
import {
  Button,
  ErrorText,
  Field,
  Loading,
  Page,
  Panel,
  Sheet,
  styles,
  colors,
} from "./src/ui";
import { planningKey, useWorkspace, Workspace } from "./src/workspace";
import { addDays, dayKey, monthRange } from "./src/dates";
import { clearStore, ensure } from "./src/store";
import { OfflineBanner } from "./src/offline";
import { clearPersistence, startPersistence } from "./src/persist";
import { KeyboardSpacer, useKeyboardOpen } from "./src/keyboard";
import { Feather } from "@expo/vector-icons";
import { color, radius, space, text as type, weight } from "./src/tokens";
import { DEV_USB, SERVER_ORIGIN } from "./src/server";

type Tab =
  | "today"
  | "tasks"
  | "calendar"
  | "chat"
  | "more"
  | "notes"
  | "graph"
  | "settings"
  | "calls"
  | "connectors"
  | "skills"
  | "activity";
const moreTabs: Tab[] = [
  "notes",
  "graph",
  "connectors",
  "skills",
  "settings",
  "calls",
  "activity",
];
/**
 * Load once, keep it (Manoj, 2026-12-04): right after sign-in, fetch today's window and this
 * month, then open Tasks, Calendar, Notes and Graph out of sight, so every first visit is
 * instant. Chat is not opened here: it starts a new session when he opens it.
 */
function Warmup({ onWarm }: { onWarm: (tabs: Tab[]) => void }) {
  const { timezone } = useWorkspace();
  useEffect(() => {
    const day = dayKey(new Date(), timezone);
    const start = addDays(day, -1);
    const end = addDays(day, 60);
    void ensure(
      planningKey(start, end, timezone),
      () => api.planning(start, end, timezone),
      60000,
      { persist: true },
    ).catch(() => {});
    const month = monthRange(day.slice(0, 7));
    void ensure(
      planningKey(month.start, month.end, timezone),
      () => api.planning(month.start, month.end, timezone),
      60000,
      { persist: true },
    ).catch(() => {});
    void syncTimezone().catch(() => {});
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void syncTimezone().catch(() => {});
    });
    const timer = setTimeout(
      // Not the graph: its page, loaded while hidden (0×0), grew GPU memory until Android
      // killed the app (2026-12-04, measured with dumpsys meminfo). It loads on first open.
      () => onWarm(["tasks", "calendar", "notes"]),
      2500,
    );
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timezone]);
  return null;
}

/** Native updates install only while no call is ringing or in progress. */
function SelfUpdate() {
  useSelfUpdate(useCalls().callBusy);
  return null;
}
function Application() {
  // The tab bar steps aside while typing, so the field and Send stay above the keyboard.
  const typing = useKeyboardOpen();
  const [ready, setReady] = useState(false);
  const [reauthenticate, setReauthenticate] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [error, setError] = useState("");
  const [origin, setOrigin] = useState(SERVER_ORIGIN);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("today");
  const [visited, setVisited] = useState<Tab[]>(["today"]);
  useEffect(
    () =>
      onSessionExpired(() => {
        if (ready) {
          setError(
            "Your session expired. Sign in again; your open drafts are preserved.",
          );
          setReauthenticate(true);
        }
      }),
    [ready],
  );
  useEffect(() => {
    // The phone's copy of cached data, before anything renders (load once, keep it).
    void startPersistence();
  }, []);
  useEffect(() => {
    let live = true;
    void restore()
      .then((value) => {
        if (live) setReady(!!value);
      })
      .catch((e) => {
        if (live) {
          setError(e.message);
          setOrigin(session()?.origin || origin);
        }
      })
      .finally(() => {
        if (live) setRestoring(false);
      });
    return () => {
      live = false;
    };
  }, []);
  const selected = (value: Tab) =>
    tab === value || (value === "more" && moreTabs.includes(tab));
  function open(value: Tab) {
    setVisited((all) => (all.includes(value) ? all : [...all, value]));
    setTab(value);
  }
  useEffect(() => {
    if (!ready) return;
    return routinePush.listen(
      () => open("today"),
      (message) => Alert.alert("Reminder response", message),
    );
  }, [ready]);
  async function login() {
    setBusy(true);
    setError("");
    try {
      await signIn(origin, password);
      setPassword("");
      setReauthenticate(false);
      setReady(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }
  if (restoring)
    return (
      <View style={[styles.screen, { justifyContent: "center" }]}>
        <Loading />
      </View>
    );
  if (!ready)
    return (
      <Page title="">
        <View style={{ height: 40 }} />
        <Panel>
          <Image
            source={require("./assets/brand/logo-mark.png")}
            accessibilityIgnoresInvertColors
            style={{
              width: 56,
              height: 56,
              borderRadius: radius.xl,
              marginBottom: space(1.5),
            }}
          />
          <Text style={eyebrow}>Your personal workspace</Text>
          <Text accessibilityRole="header" style={styles.title}>
            Welcome to Yggdras
          </Text>
          <Text style={[styles.subtitle, { marginBottom: 6 }]}>
            A little clarity, wherever you are.
          </Text>
          <Field
            label="Application address"
            value={origin}
            onChangeText={setOrigin}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            textContentType="password"
            autoCapitalize="none"
            onSubmitEditing={() => void login()}
          />
          <ErrorText message={error} />
          <Button
            title={busy ? "Signing in…" : "Sign in"}
            primary
            disabled={busy || !password}
            onPress={() => void login()}
          />
          {session() && (
            <Button
              title="Retry saved connection"
              onPress={() => {
                setError("");
                void restore()
                  .then((value) => setReady(!!value))
                  .catch((e) => setError(e.message));
              }}
            />
          )}
        </Panel>
        <Text style={styles.subtitle}>
          {DEV_USB
            ? "Developer build: http://127.0.0.1:3000 works over USB with adb reverse."
            : "Connects to your hosted Yggdras over HTTPS. Change the address only if it moved."}
        </Text>
      </Page>
    );
  return (
    <Workspace>
      <CallProvider>
        <SelfUpdate />
        <Warmup
          onWarm={(tabs) =>
            setVisited((all) => [
              ...all,
              ...tabs.filter((t) => !all.includes(t)),
            ])
          }
        />
        <View style={styles.screen}>
          <OfflineBanner />
          <Sheet
            visible={reauthenticate}
            title="Sign in again"
            onClose={() => setReauthenticate(false)}
          >
            <Text style={styles.subtitle}>Your open drafts stay in place.</Text>
            <Field
              label="Password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
            />
            <ErrorText message={error} />
            <Button
              title={busy ? "Signing in…" : "Sign in"}
              primary
              disabled={busy || !password}
              onPress={() => void login()}
            />
          </Sheet>
          {visited.map((value) => (
            <View
              key={value}
              style={{ flex: 1, display: value === tab ? "flex" : "none" }}
            >
              {value === "today" && (
                <TodayScreen
                  active={tab === value}
                  openNotes={() => open("notes")}
                />
              )}
              {value === "tasks" && <TaskList active={tab === value} />}
              {value === "calendar" && <Calendar active={tab === value} />}
              {value === "chat" && (
                <Chat active={tab === value} onNavigate={open} />
              )}
              {value === "calls" && <Calls />}
              {value === "connectors" && <Connectors active={tab === value} />}
              {value === "skills" && (
                <Skills active={tab === value} onUse={() => open("chat")} />
              )}
              {value === "activity" && (
                <ActivityScreen active={tab === value} />

              )}
              {(value === "notes" || value === "graph") && (
                <Embedded view={value} active={tab === value} />
              )}
              {value === "settings" && (
                <Settings
                  active={tab === value}
                  onLogout={() => {
                    clearStore();
                    void clearPersistence();
                    setReady(false);
                    setTab("today");
                    setVisited(["today"]);
                  }}
                />
              )}
              {value === "more" && (
                <Page title="Your workspace">
                  <Panel>
                    {(
                      [
                        ["notes", "Notes", "Your brain, note by note"],
                        ["graph", "Graph", "How your notes connect"],
                        [
                          "connectors",
                          "Connectors",
                          "Services Yggdras can reach",
                        ],
                        ["skills", "Skills", "What Yggdras knows how to do"],
                        ["calls", "Calls", "Talk with Yggdras"],
                        [
                          "activity",
                          "Activity",
                          "What ran, what it cost, what failed",
                        ],
                        ["settings", "Settings", "Account and preferences"],
                      ] as const
                    ).map(([value, label, hint], index) => {
                      const icon = (
                        {
                          notes: "file-text",
                          graph: "share-2",
                          connectors: "link",
                          skills: "zap",
                          calls: "phone",
                          activity: "activity",
                          settings: "settings",
                        } as const
                      )[value];
                      return (
                        <Pressable
                          key={value}
                          accessibilityRole="button"
                          accessibilityLabel={label}
                          onPress={() => open(value)}
                          style={({ pressed }) => ({
                            flexDirection: "row",
                            alignItems: "center",
                            gap: space(3),
                            minHeight: 56,
                            paddingVertical: space(2),
                            borderTopWidth: index ? 1 : 0,
                            borderTopColor: colors.line,
                            opacity: pressed ? 0.7 : 1,
                          })}
                        >
                          <Feather name={icon} size={20} color={color.muted} />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.text}>{label}</Text>
                            <Text style={[styles.subtitle, type.xs]}>
                              {hint}
                            </Text>
                          </View>
                          <Feather
                            name="chevron-right"
                            size={18}
                            color={color.muted}
                          />
                        </Pressable>
                      );
                    })}
                  </Panel>
                </Page>
              )}
            </View>
          ))}
          {!typing && (
            <View
              accessibilityRole="tablist"
              style={{
                flexDirection: "row",
                marginHorizontal: space(3),
                marginBottom: space(2.5),
                marginTop: space(1),
                padding: space(1),
                borderRadius: radius.xl,
                borderWidth: 1,
                borderColor: colors.glassBorder,
                backgroundColor: colors.glass,
              }}
            >
              {(["today", "tasks", "calendar", "chat", "more"] as const).map(
                (value) => (
                  <Pressable
                    key={value}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: selected(value) }}
                    onPress={() => open(value)}
                    style={({ pressed }) => ({
                      flex: 1,
                      minHeight: 56,
                      gap: space(0.5),
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: radius.lg,
                      backgroundColor: selected(value)
                        ? color.selected
                        : "transparent",
                      opacity: pressed ? 0.7 : 1,
                    })}
                  >
                    <Feather
                      name={
                        (
                          {
                            today: "sun",
                            tasks: "check-circle",
                            calendar: "calendar",
                            chat: "message-circle",
                            more: "grid",
                          } as const
                        )[value]
                      }
                      size={20}
                      color={selected(value) ? color.text : color.muted}
                    />
                    <Text
                      style={{
                        ...type.xs,
                        fontWeight: selected(value)
                          ? weight.semibold
                          : weight.normal,
                        color: selected(value) ? colors.text : colors.muted,
                      }}
                    >
                      {value[0].toUpperCase() + value.slice(1)}
                    </Text>
                  </Pressable>
                ),
              )}
            </View>
          )}
        </View>
      </CallProvider>
    </Workspace>
  );
}
const eyebrow = { ...type.xs, fontWeight: weight.medium, color: colors.muted };
export default function App() {
  return (
    <SafeAreaProvider>
      <View style={styles.root}>
        <Scenery />
        <SafeAreaView style={styles.screen}>
          <StatusBar
            barStyle="light-content"
            translucent
            backgroundColor="transparent"
          />
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <Application />
          </KeyboardAvoidingView>
          {/* Android 15+ is edge to edge: the window no longer shrinks for the keyboard
              (2026-12-02), so the app makes room itself. */}
          <KeyboardSpacer />
        </SafeAreaView>
      </View>
    </SafeAreaProvider>
  );
}
