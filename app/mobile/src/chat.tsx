import { Feather } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import type React from "react";
import { color, radius, text, touchMin, weight } from "./tokens";
import { ReviewCards } from "./review-cards";
import {
  Alert,
  AppState,
  FlatList,
  Modal,
  Pressable,
  Share,
  Text,
  TextInput,
  View,
} from "react-native";
import { Markdown } from "./markdown";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { randomUUID } from "expo-crypto";
import { api, request } from "./api";
import { Reviews } from "./reviews";
import {
  type Skill,
  SlashList,
  skillTitle,
  slashMatches,
  useSkillPick,
} from "./skill-picker";
import {
  Button,
  ErrorText,
  Field,
  Loading,
  Panel,
  Sheet,
  styles,
  colors,
} from "./ui";
import type {
  Attachment,
  Catalog,
  Conversation,
  History,
  Message,
} from "./types";

export function Chat({
  active,
  onNavigate,
}: {
  active: boolean;
  /** Opens another part of the app from the drawer (notes, connectors, skills). */
  onNavigate?: (tab: "notes" | "connectors" | "skills") => void;
}) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [drawer, setDrawer] = useState(false);
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [actions, setActions] = useState(false);
  const [menuFor, setMenuFor] = useState<Message | null>(null);
  const [rename, setRename] = useState(false);
  const [title, setTitle] = useState("");
  const [route, setRoute] = useState(false);
  // A new chat's agent and model, applied when the first message creates it (2026-12-05:
  // the switcher sat hidden under "…"; now it is a chip above the composer).
  const [pick, setPick] = useState<{
    agent_id: string;
    model_id: string;
  } | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [editText, setEditText] = useState("");
  // The skill for the next message: "/" in the composer, or a tap on the Skills page.
  const [skill, setSkill] = useState<Skill | null>(null);
  const [skills, setSkills] = useState<Skill[] | null>(null);
  const slash = draft.startsWith("/");
  useEffect(() => {
    if (!slash || skills) return;
    request<Skill[]>("yggdras/skills")
      .then(setSkills)
      .catch(() => setSkills([]));
  }, [slash, skills]);
  const matches = skills ? slashMatches(draft, skills) : null;
  function choose(value: Skill) {
    setSkill(value);
    // A skill with no input can be sent as it is; one with an input asks for it.
    setDraft(value.input ? "" : skillTitle(value.name));
  }
  useSkillPick(choose);
  const selected = useRef<string | null>(null);
  const visible = useRef(active);
  visible.current = active;
  const drafts = useRef(new Map<string, string>());
  async function list(more = false) {
    const found = await api.conversations(
      query,
      more ? cursor || undefined : undefined,
      archived,
    );
    setConversations((items) =>
      more ? [...items, ...found.conversations] : found.conversations,
    );
    setCursor(found.next);
  }
  async function open(id: string) {
    // Keep the draft of the chat being left. Not when re-opening the same chat: a new
    // chat's first send opens it, and saving here brought the sent text back (2026-12-05).
    if (selected.current && selected.current !== id)
      drafts.current.set(selected.current, draft);
    selected.current = id;
    setError("");
    setLoading(true);
    try {
      const value = await api.history(id);
      if (selected.current !== id) return;
      setHistory(value);
      setDraft(drafts.current.get(id) || "");
      setFiles(value.attachments.filter((a) => !a.message_id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open conversation.");
    } finally {
      setLoading(false);
    }
  }
  async function reload() {
    if (!selected.current) return;
    const value = await api.history(selected.current);
    if (selected.current === value.conversation.id)
      setHistory((current) => {
        if (!current || current.conversation.id !== value.conversation.id)
          return value;
        const first = value.messages[0]?.ordinal;
        const prefix =
          first === undefined
            ? []
            : current.messages.filter((message) => message.ordinal < first);
        return {
          ...value,
          messages: [...prefix, ...value.messages],
          next_before: prefix.length ? current.next_before : value.next_before,
        };
      });
  }
  useEffect(() => {
    if (!active) return;
    let live = true;
    const timer = setTimeout(() => {
      void Promise.all([
        api.catalog(),
        api.conversations(query, undefined, archived),
      ])
        .then(([capability, result]) => {
          if (live) {
            setCatalog(capability.catalog);
            setConversations(result.conversations);
            setCursor(result.next);
          }
        })
        .catch((e) => {
          if (live) setError(e.message);
        });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, active, archived]);
  useEffect(() => {
    if (!active || !history) return;
    let fetching = false;
    const tick = () => {
      if (!visible.current || fetching || AppState.currentState !== "active")
        return;
      fetching = true;
      void reload()
        .catch((e) => setError(e.message))
        .finally(() => {
          fetching = false;
        });
    };
    const timer = setInterval(tick, 2000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") tick();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [active, history?.conversation.id]);
  async function perform(operation: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }
  const conversation = history?.conversation;
  const available =
    catalog?.agents.some(
      (a) => a.id === conversation?.agent_id && a.available,
    ) &&
    catalog?.models.some((m) => m.id === conversation?.model_id && m.available);
  /** A new chat is created by its first message (or file), titled by its first words. */
  async function ensureConversation(first = "") {
    if (conversation) return conversation;
    const words = first.trim().replace(/\s+/g, " ");
    const value = await api.chat<{ conversation: Conversation }>(
      "conversation.create",
      {
        title: words
          ? words.length > 60
            ? `${words.slice(0, 57)}…`
            : words
          : "New conversation",
      },
    );
    selected.current = value.conversation.id;
    if (
      pick &&
      (pick.agent_id !== value.conversation.agent_id ||
        pick.model_id !== value.conversation.model_id)
    ) {
      const routed = await api.chat<{ conversation: Conversation }>(
        "conversation.route",
        pick,
        value.conversation.id,
        value.conversation.version,
      );
      setPick(null);
      return routed.conversation;
    }
    setPick(null);
    return value.conversation;
  }
  async function send() {
    if (!draft.trim() && !files.length) return;
    const target = await ensureConversation(draft);
    const ready =
      catalog?.agents.some((a) => a.id === target.agent_id && a.available) &&
      catalog?.models.some((m) => m.id === target.model_id && m.available);
    await api.chat(
      "message.send",
      {
        content: draft,
        attachment_ids: files.map((f) => f.id),
        deliver: !!ready,
        ...(skill ? { skill: skill.name } : {}),
      },
      target.id,
    );
    setSkill(null);
    setDraft("");
    drafts.current.delete(target.id);
    setFiles([]);
    if (conversation) await reload();
    else await open(target.id);
    await list();
  }
  async function attach() {
    const result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (asset.size && asset.size > 10 * 1024 * 1024)
      throw new Error("Choose a file smaller than 10 MB.");
    const bytes = await new File(asset.uri).arrayBuffer();
    const target = await ensureConversation(draft);
    if (!conversation) await open(target.id);
    const uploaded = await api.upload(target.id, asset, bytes, randomUUID());
    setFiles((all) => [...all, uploaded]);
  }
  async function older() {
    if (!conversation || !history?.next_before) return;
    const earlier = await api.history(conversation.id, history.next_before);
    setHistory((current) =>
      current
        ? {
            ...current,
            messages: [...earlier.messages, ...current.messages],
            next_before: earlier.next_before,
          }
        : current,
    );
  }
  const back = () => {
    if (conversation) drafts.current.set(conversation.id, draft);
    selected.current = null;
    setHistory(null);
    setDraft("");
    setFiles([]);
    void list().catch((e) => setError(e.message));
  };
  return (
    <View style={styles.screen}>
      <View
        style={[styles.content, { paddingTop: 8, paddingBottom: 4, gap: 8 }]}
      >
        {/* Like Claude's app (Manoj, 2026-12-04): chat opens on a new chat; past chats,
            memory, connectors and skills live in the drawer on the left. */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <IconButton
            icon="menu"
            label="Chats and tools"
            onPress={() => setDrawer(true)}
          />
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            style={[styles.text, { flex: 1, fontWeight: weight.semibold }]}
          >
            {conversation ? conversation.title || "Chat" : "New chat"}
          </Text>
          {conversation && (
            <IconButton
              icon="more-horizontal"
              label="Conversation actions"
              onPress={() => setActions(true)}
            />
          )}
          <IconButton
            icon="edit"
            label="New chat"
            onPress={back}
            disabled={!conversation}
          />
        </View>
        <ErrorText message={error} />
        {loading && <Loading />}
      </View>
      {conversation ? (
        <>
          <FlatList
            // Inverted: a chat opens at its newest message, like a messenger.
            inverted
            data={[...(history?.messages || [])].reverse()}
            keyExtractor={(m) => m.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: 16,
              paddingBottom: 12,
              gap: 12,
            }}
            ListFooterComponent={
              history?.next_before ? (
                <Button
                  title="Earlier messages"
                  onPress={() => void perform(older)}
                />
              ) : null
            }
            renderItem={({ item }) => {
              const request = history?.requests.find(
                (r) =>
                  r.user_message_id === item.id &&
                  !["completed", "cancelled"].includes(r.state),
              );
              const mine = item.role === "user";
              return (
                <Pressable
                  accessibilityRole="text"
                  accessibilityHint={
                    mine && !item.deleted_at
                      ? "Long press for message actions"
                      : undefined
                  }
                  delayLongPress={350}
                  onLongPress={
                    mine && !item.deleted_at
                      ? () => setMenuFor(item)
                      : undefined
                  }
                  style={{
                    alignSelf: mine ? "flex-end" : "flex-start",
                    maxWidth: mine ? "85%" : "100%",
                    gap: 6,
                    padding: 12,
                    borderRadius: radius.xl,
                    borderWidth: mine ? 0 : 1,
                    borderColor: colors.glassBorder,
                    backgroundColor: mine ? colors.accent : colors.glass,
                  }}
                >
                  {!mine && (
                    <Text style={[styles.label, { marginBottom: 0 }]}>
                      {conversation.agent_id === "lia" ? "Lia" : "Yggdras"}
                    </Text>
                  )}
                  {item.deleted_at ? (
                    <Text style={styles.subtitle}>Message deleted</Text>
                  ) : mine ? (
                    <Text
                      selectable
                      style={[styles.text, { color: colors.ink }]}
                    >
                      {item.content}
                    </Text>
                  ) : (
                    <Markdown source={item.content} />
                  )}
                  {history?.attachments
                    .filter((a) => a.message_id === item.id)
                    .map((a) => (
                      <Text
                        key={a.id}
                        style={[styles.subtitle, mine && { color: colors.ink }]}
                      >
                        Attachment · {a.name}
                      </Text>
                    ))}
                  {request && (
                    <>
                      <Text
                        style={[styles.subtitle, mine && { color: colors.ink }]}
                      >
                        {request.state === "held"
                          ? "Saved. Not sent to an agent."
                          : request.state === "failed"
                            ? request.error || "Response failed."
                            : `${conversation.agent_id === "lia" ? "Lia" : "Yggdras"} is working…`}
                      </Text>
                      {["queued", "streaming"].includes(request.state) && (
                        <BubbleAction
                          title="Stop response"
                          onLight={mine}
                          disabled={busy}
                          onPress={() =>
                            void perform(async () => {
                              await api.chat(
                                "request.cancel",
                                {},
                                request.id,
                                request.version,
                              );
                              await reload();
                            })
                          }
                        />
                      )}
                      {available &&
                        ["failed", "held"].includes(request.state) && (
                          <BubbleAction
                            title="Resend"
                            onLight={mine}
                            disabled={busy}
                            onPress={() =>
                              void perform(async () => {
                                await api.chat(
                                  "message.resend",
                                  {},
                                  item.id,
                                  item.version,
                                );
                                await reload();
                              })
                            }
                          />
                        )}
                    </>
                  )}
                </Pressable>
              );
            }}
          />
          {/* Proposed changes and notes wait here for Manoj's button (2026-11-29). */}
          <ReviewCards conversationId={conversation.id} />
        </>
      ) : (
        <View
          style={{ flex: 1, justifyContent: "center", padding: 24, gap: 8 }}
        >
          <Text style={[styles.title, { textAlign: "center" }]}>
            What's on your mind?
          </Text>
          <Text style={[styles.subtitle, { textAlign: "center" }]}>
            Ask about your notes, plan your day, or think something through.
          </Text>
        </View>
      )}
      <View
        style={{
          margin: 8,
          marginTop: 4,
          padding: 8,
          gap: 8,
          borderRadius: radius.xl,
          borderColor: colors.glassBorder,
          borderWidth: 1,
          backgroundColor: colors.glass,
        }}
      >
        {conversation && !available && (
          <Text style={styles.subtitle}>
            Messages are saved. They will only be processed if you resend after
            connecting an agent.
          </Text>
        )}
        {files.map((file) => (
          <View key={file.id} style={styles.row}>
            <Text style={[styles.subtitle, { flex: 1 }]}>{file.name}</Text>
            <Button
              title="Remove attachment"
              onPress={() =>
                void perform(async () => {
                  await api.chat("attachment.remove", {}, file.id);
                  setFiles((all) => all.filter((f) => f.id !== file.id));
                })
              }
            />
          </View>
        ))}
        {matches && <SlashList matches={matches} onPick={choose} />}
        {skill && (
          <View style={styles.row}>
            <Text style={[styles.subtitle, { flex: 1 }]}>
              Using {skillTitle(skill.name)}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Remove skill"
              onPress={() => setSkill(null)}
              hitSlop={8}
            >
              <Feather name="x" size={18} color={colors.muted} />
            </Pressable>
          </View>
        )}
        <RouteChip
          agent={
            catalog?.agents.find(
              (a) =>
                a.id ===
                (conversation?.agent_id ?? pick?.agent_id ?? "yggdras"),
            )?.name ?? "Yggdras"
          }
          model={
            catalog?.models.find(
              (m) =>
                m.id ===
                (conversation?.model_id ?? pick?.model_id ?? "default"),
            )?.name ?? "Default"
          }
          onPress={() => setRoute(true)}
        />
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Attach file or image"
            disabled={busy || files.length >= 5 || !!conversation?.archived}
            onPress={() => void perform(attach)}
            style={{
              width: 44,
              height: 44,
              borderRadius: radius.xl,
              borderWidth: 1,
              borderColor: colors.buttonBorder,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Feather name="plus" size={22} color={colors.text} />
          </Pressable>
          <TextInput
            accessibilityLabel="Message"
            placeholder={
              skill?.input
                ? `Your ${skill.input}`
                : conversation
                  ? "Message"
                  : "Ask Yggdras anything"
            }
            placeholderTextColor={colors.faint}
            value={draft}
            onChangeText={setDraft}
            multiline
            maxLength={50000}
            style={[styles.input, { flex: 1, maxHeight: 120 }]}
          />
          {/* Round send button, as in Messages: an arrow, accent when ready. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              available || !conversation ? "Send" : "Save message"
            }
            accessibilityState={{
              disabled:
                busy ||
                !!conversation?.archived ||
                (!draft.trim() && !files.length),
              busy,
            }}
            disabled={
              busy ||
              !!conversation?.archived ||
              (!draft.trim() && !files.length)
            }
            onPress={() => void perform(send)}
            style={({ pressed }) => {
              const ready =
                !busy &&
                !!!conversation?.archived &&
                (!!draft.trim() || files.length > 0);
              return {
                width: touchMin,
                height: touchMin,
                borderRadius: radius.full,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: ready ? colors.accent : colors.buttonFill,
                borderWidth: 1,
                borderColor: ready ? colors.accent : colors.buttonBorder,
                opacity: pressed ? 0.8 : 1,
              };
            }}
          >
            <Feather
              name={
                busy
                  ? "loader"
                  : available || !conversation
                    ? "arrow-up"
                    : "save"
              }
              size={22}
              color={
                !busy && (draft.trim() || files.length)
                  ? colors.ink
                  : colors.muted
              }
            />
          </Pressable>
        </View>
      </View>
      {drawer && (
        <ChatDrawer
          conversations={conversations}
          current={conversation?.id}
          query={query}
          setQuery={setQuery}
          archived={archived}
          setArchived={setArchived}
          more={cursor ? () => void perform(() => list(true)) : undefined}
          onOpen={(id) => {
            setDrawer(false);
            void open(id);
          }}
          onNew={() => {
            setDrawer(false);
            back();
          }}
          onNavigate={onNavigate}
          onClose={() => setDrawer(false)}
        />
      )}
      {menuFor && (
        <Sheet visible title="Message" onClose={() => setMenuFor(null)}>
          <Button
            title="Edit message"
            disabled={busy}
            onPress={() => {
              setEditing(menuFor);
              setEditText(menuFor.content);
              setMenuFor(null);
            }}
          />
          <Button
            title="Delete message"
            disabled={busy}
            onPress={() => {
              const item = menuFor;
              setMenuFor(null);
              Alert.alert(
                "Delete this message?",
                "Its attachment data will also be removed.",
                [
                  { text: "Keep", style: "cancel" },
                  {
                    text: "Delete",
                    style: "destructive",
                    onPress: () =>
                      void perform(async () => {
                        await api.chat(
                          "message.delete",
                          {},
                          item.id,
                          item.version,
                        );
                        await reload();
                      }),
                  },
                ],
              );
            }}
          />
        </Sheet>
      )}
      {conversation && (
        <Sheet
          visible={actions}
          title="Conversation actions"
          onClose={() => setActions(false)}
        >
          <Button
            title={`${conversation.agent_id} · ${conversation.model_id}`}
            onPress={() => setRoute(true)}
          />
          <Button title="Review changes" onPress={() => setReviewing(true)} />
          <Button
            title={conversation.archived ? "Restore chat" : "Archive chat"}
            onPress={() =>
              void perform(async () => {
                await api.chat(
                  "conversation.archive",
                  { archived: !conversation.archived },
                  conversation.id,
                  conversation.version,
                );
                await reload();
                await list();
              })
            }
          />
          <Button
            title="Rename"
            onPress={() => {
              setTitle(conversation.title);
              setRename(true);
            }}
          />
          <Button
            title="Export"
            onPress={() =>
              void perform(async () => {
                const data = await api.export(conversation.id);
                await Share.share({
                  message: JSON.stringify(data, null, 2),
                  title: conversation.title,
                });
              })
            }
          />
          <Button
            title="Delete"
            onPress={() =>
              Alert.alert(
                "Delete conversation?",
                "Messages and attachments in this conversation will be removed.",
                [
                  { text: "Keep", style: "cancel" },
                  {
                    text: "Delete",
                    style: "destructive",
                    onPress: () =>
                      void perform(async () => {
                        await api.chat(
                          "conversation.delete",
                          {},
                          conversation.id,
                          conversation.version,
                        );
                        back();
                      }),
                  },
                ],
              )
            }
          />
        </Sheet>
      )}
      {reviewing && <Reviews onClose={() => setReviewing(false)} />}
      <Sheet
        visible={rename}
        title="Rename conversation"
        onClose={() => setRename(false)}
      >
        <Field
          label="Conversation title"
          value={title}
          onChangeText={setTitle}
        />
        <Button
          title="Save name"
          primary
          disabled={busy}
          onPress={() =>
            void perform(async () => {
              await api.chat(
                "conversation.rename",
                { title },
                conversation!.id,
                conversation!.version,
              );
              setRename(false);
              await reload();
              await list();
            })
          }
        />
        <ErrorText message={error} />
      </Sheet>
      <Sheet
        visible={route}
        title="Who would you like to talk to?"
        onClose={() => setRoute(false)}
      >
        {catalog?.agents.map((agent) => (
          <Panel key={agent.id}>
            <Text style={styles.text}>
              {agent.name}
              {!agent.available ? " · not connected" : ""}
            </Text>
            {agent.models.map((id) => {
              const model = catalog.models.find((m) => m.id === id);
              return (
                <Button
                  key={id}
                  title={`${model?.name || id}${!model?.available ? " · not connected" : ""}`}
                  primary={
                    (conversation?.agent_id ?? pick?.agent_id ?? "yggdras") ===
                      agent.id &&
                    (conversation?.model_id ?? pick?.model_id ?? "default") ===
                      id
                  }
                  disabled={busy}
                  onPress={() =>
                    void perform(async () => {
                      if (!conversation) {
                        setPick({ agent_id: agent.id, model_id: id });
                        setRoute(false);
                        return;
                      }
                      await api.chat(
                        "conversation.route",
                        { agent_id: agent.id, model_id: id },
                        conversation!.id,
                        conversation!.version,
                      );
                      setRoute(false);
                      await reload();
                    })
                  }
                />
              );
            })}
          </Panel>
        ))}
        <ErrorText message={error} />
      </Sheet>
      <Sheet
        visible={!!editing}
        title="Edit message"
        onClose={() => setEditing(null)}
      >
        <Field
          label="Message text"
          value={editText}
          onChangeText={setEditText}
          multiline
        />
        <Text style={styles.subtitle}>
          Saving an edit does not automatically resend it.
        </Text>
        <Button
          title="Save edit"
          primary
          disabled={busy}
          onPress={() =>
            void perform(async () => {
              await api.chat(
                "message.edit",
                { content: editText },
                editing!.id,
                editing!.version,
              );
              setEditing(null);
              await reload();
            })
          }
        />
        <ErrorText message={error} />
      </Sheet>
    </View>
  );
}

/** A small action inside a chat bubble, readable on the light (own) bubble too. */
function IconButton({
  icon,
  label,
  onPress,
  disabled = false,
}: {
  icon: React.ComponentProps<typeof Feather>["name"];
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        minWidth: touchMin,
        minHeight: touchMin,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <Feather name={icon} size={22} color={colors.text} />
    </Pressable>
  );
}

/** The left drawer (2026-12-04): new chat, search, recent chats, and Yggdras's tools. */
function ChatDrawer({
  conversations,
  current,
  query,
  setQuery,
  archived,
  setArchived,
  more,
  onOpen,
  onNew,
  onNavigate,
  onClose,
}: {
  conversations: Conversation[];
  current?: string;
  query: string;
  setQuery: (q: string) => void;
  archived: boolean;
  setArchived: (a: boolean) => void;
  more?: () => void;
  onOpen: (id: string) => void;
  onNew: () => void;
  onNavigate?: (tab: "notes" | "connectors" | "skills") => void;
  onClose: () => void;
}) {
  const row = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 12,
    minHeight: touchMin,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, flexDirection: "row" }}>
        <View
          style={{
            width: "84%",
            backgroundColor: colors.glassStrong,
            borderRightWidth: 1,
            borderColor: colors.glassBorder,
            paddingTop: 48,
            paddingHorizontal: 12,
            gap: 8,
          }}
        >
          <Pressable
            accessibilityRole="button"
            onPress={onNew}
            style={[row, { backgroundColor: colors.buttonFill }]}
          >
            <Feather name="edit" size={20} color={colors.text} />
            <Text style={styles.text}>New chat</Text>
          </Pressable>
          <TextInput
            accessibilityLabel="Search conversations"
            placeholder="Search chats"
            placeholderTextColor={colors.faint}
            value={query}
            onChangeText={setQuery}
            style={styles.input}
          />
          {(
            [
              ["notes", "book-open", "Memory", "Your notes"],
              ["connectors", "link", "Connectors", ""],
              ["skills", "zap", "Skills", ""],
            ] as const
          ).map(([tab, icon, label]) => (
            <Pressable
              key={tab}
              accessibilityRole="button"
              onPress={() => {
                onClose();
                onNavigate?.(tab);
              }}
              style={row}
            >
              <Feather name={icon} size={20} color={colors.muted} />
              <Text style={styles.text}>{label}</Text>
            </Pressable>
          ))}
          <Text style={[styles.label, { marginTop: 8, marginBottom: 0 }]}>
            {archived ? "Archived" : "Recent"}
          </Text>
          <FlatList
            data={conversations}
            keyExtractor={(c) => c.id}
            ListEmptyComponent={
              <Text style={styles.subtitle}>No chats yet.</Text>
            }
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open ${item.title}`}
                onPress={() => onOpen(item.id)}
                style={[
                  row,
                  item.id === current && { backgroundColor: colors.buttonFill },
                ]}
              >
                <Text numberOfLines={1} style={[styles.text, { flex: 1 }]}>
                  {item.title}
                </Text>
              </Pressable>
            )}
            ListFooterComponent={
              <View style={{ gap: 4, paddingBottom: 24 }}>
                {more && <Button title="Load more chats" onPress={more} />}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setArchived(!archived)}
                  style={row}
                >
                  <Text style={[styles.subtitle, { color: colors.accent }]}>
                    {archived ? "Show active chats" : "Show archived chats"}
                  </Text>
                </Pressable>
              </View>
            }
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close chats"
          onPress={onClose}
          style={{ flex: 1, backgroundColor: color.scrim }}
        />
      </View>
    </Modal>
  );
}

function BubbleAction({
  title,
  onPress,
  disabled,
  onLight,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  onLight: boolean;
}) {
  const color = onLight ? colors.ink : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        alignSelf: "flex-start",
        minHeight: touchMin,
        justifyContent: "center",
        paddingHorizontal: 15,
        borderRadius: radius.xl,
        borderWidth: 1,
        borderColor: color,
        opacity: disabled ? 0.5 : pressed ? 0.7 : 1,
      })}
    >
      <Text style={[styles.buttonText, { color }]}>{title}</Text>
    </Pressable>
  );
}

/** The agent and model this chat talks to, always in view above the composer. */
function RouteChip({
  agent,
  model,
  onPress,
}: {
  agent: string;
  model: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Talking to ${agent}, ${model}. Choose agent and model`}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => ({
        alignSelf: "flex-start",
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: radius.full,
        borderWidth: 1,
        borderColor: colors.buttonBorder,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Feather name="cpu" size={14} color={colors.muted} />
      <Text style={[styles.subtitle, { color: colors.text }]}>
        {agent} · {model}
      </Text>
      <Feather name="chevron-down" size={14} color={colors.muted} />
    </Pressable>
  );
}
