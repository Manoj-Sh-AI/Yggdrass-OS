import { Feather } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { color, heading, radius, text, weight } from "./tokens";
import { Image, Pressable, Text, View } from "react-native";
import { request } from "./api";
import { APP_LOGOS } from "./app-logos";
import { folderColor } from "./folder-colors";
import {
  CadenceBadge,
  type Skill,
  groupByDomain,
  pickSkill,
} from "./skill-picker";
import {
  Button,
  ErrorText,
  Field,
  Loading,
  Page,
  Panel,
  Sheet,
  colors,
  styles,
} from "./ui";

/** Same shapes as the web catalog (web/src/lib/catalog.ts). */
export type ConnectorStatus =
  "connected" | "available" | "needs_setup" | "unavailable";
export type Connector = {
  name: string;
  title: string;
  domain: string;
  enabled: boolean;
  missing_env: string[];
  tools: string[];
  group?: string;
  description?: string;
  status?: ConnectorStatus;
  tool_count?: number;
};
export type { Skill };
/** `experience`: the lessons of the improvements Manoj approved (weekly cycle, Phase 5). */
type SkillDetail = Skill & { instructions: string; experience?: string[] };
type Folder = { value: string; name: string };

export const humanize = (name: string) => {
  const words = name.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
export const unlockedBy = (c: Pick<Connector, "domain">, skills: Skill[]) =>
  skills.filter((s) => s.domains.includes(c.domain)).map((s) => s.name);
export const statusOf = (c: Connector): ConnectorStatus =>
  c.status ||
  (c.missing_env.length
    ? "needs_setup"
    : c.enabled
      ? "connected"
      : "available");
export const connectorsFor = (s: Pick<Skill, "domains">, all: Connector[]) =>
  all
    .filter((c) => statusOf(c) === "connected" && s.domains.includes(c.domain))
    .map((c) => c.title);
export function connectorState(c: Connector) {
  const status = statusOf(c);
  if (status === "unavailable") return "Not available yet";
  if (status === "needs_setup") return "Needs setup on the laptop";
  if (status === "available") return "Not connected";
  const count = c.tool_count ?? c.tools.length;
  if (!c.enabled) return "Connected · switched off";
  return `Connected · ${count} tool${count === 1 ? "" : "s"}`;
}
const ORDER: ConnectorStatus[] = [
  "connected",
  "available",
  "needs_setup",
  "unavailable",
];
export function groupConnectors(all: Connector[], query = "") {
  const q = query.trim().toLowerCase();
  const groups = new Map<string, Connector[]>();
  for (const c of all) {
    const text = `${c.title} ${c.description || ""} ${c.group || ""}`;
    if (q && !text.toLowerCase().includes(q)) continue;
    const g = c.group || "Your own";
    groups.set(g, [...(groups.get(g) || []), c]);
  }
  return [...groups.entries()].map(([group, items]) => ({
    group,
    items: [...items].sort(
      (a, b) => ORDER.indexOf(statusOf(a)) - ORDER.indexOf(statusOf(b)),
    ),
  }));
}

const failure = (e: unknown) =>
  e instanceof Error ? e.message : "The catalog is unavailable.";

function useCatalog(active: boolean) {
  const [connectors, setConnectors] = useState<Connector[] | null>(null);
  const [skills, setSkills] = useState<Skill[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const [c, s] = await Promise.all([
        request<Connector[]>("yggdras/connectors"),
        request<Skill[]>("yggdras/skills"),
      ]);
      setConnectors(c);
      setSkills(s);
      setError("");
    } catch (e) {
      setError(failure(e));
    }
  }, []);
  useEffect(() => {
    if (active) void load();
  }, [active, load]);
  return { connectors, setConnectors, skills, error, load };
}

function Tag({ label }: { label: string }) {
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: colors.line,
        backgroundColor: color.selected,
        borderRadius: radius.md,
        paddingHorizontal: 9,
        paddingVertical: 3,
      }}
    >
      <Text style={{ color: colors.text, fontSize: text.xs.fontSize }}>
        {label}
      </Text>
    </View>
  );
}

function StatusDot({ status }: { status: ConnectorStatus }) {
  return (
    <View
      style={{
        width: 8,
        height: 8,
        borderRadius: radius.xs,
        backgroundColor:
          status === "connected"
            ? colors.accent
            : status === "available"
              ? colors.muted
              : "transparent",
        borderWidth: 1,
        borderColor: colors.muted,
      }}
    />
  );
}

export function Connectors({ active }: { active: boolean }) {
  const { connectors, skills, error, load } = useCatalog(active);
  const [query, setQuery] = useState("");
  const groups = connectors ? groupConnectors(connectors, query) : [];
  const connected = (connectors || []).filter(
    (c) => statusOf(c) === "connected",
  ).length;
  return (
    <Page
      title="Connectors"
      subtitle="Apps Yggdras can reach once you sign in on the laptop. It reads them only for the task at hand and asks before changing anything."
    >
      <ErrorText message={error} />
      {error && <Button title="Try again" onPress={() => void load()} />}
      {!error && !connectors && <Loading />}
      {connectors && (
        <>
          <Field
            label={`Find an app · ${connected} connected of ${connectors.length}`}
            value={query}
            onChangeText={setQuery}
            placeholder="Search apps"
            autoCorrect={false}
          />
          {groups.map(({ group, items }) => (
            <View key={group} style={{ gap: 8 }}>
              <Text
                accessibilityRole="header"
                style={[
                  styles.label,
                  {
                    marginBottom: 0,
                    marginLeft: 4,
                    color: colors.text,
                    textShadowColor: heading.textShadowColor,
                    textShadowOffset: heading.textShadowOffset,
                    textShadowRadius: heading.textShadowRadius,
                  },
                ]}
              >
                {group}
              </Text>
              <Panel>
                {items.map((c, index) => {
                  const status = statusOf(c);
                  const using = unlockedBy(c, skills || []);
                  return (
                    <View
                      key={c.name}
                      accessible
                      accessibilityLabel={`${c.title}. ${connectorState(c)}.`}
                      style={{
                        gap: 4,
                        paddingTop: index ? 12 : 0,
                        borderTopWidth: index ? 1 : 0,
                        borderTopColor: colors.line,
                        opacity: status === "unavailable" ? 0.65 : 1,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 10,
                        }}
                      >
                        {APP_LOGOS[c.name] ? (
                          <Image
                            source={APP_LOGOS[c.name]}
                            accessibilityIgnoresInvertColors
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: radius.md,
                            }}
                          />
                        ) : (
                          <StatusDot status={status} />
                        )}
                        <Text
                          style={[
                            styles.text,
                            { flex: 1, fontSize: text.base.fontSize },
                          ]}
                        >
                          {c.title}
                        </Text>
                        <Text
                          style={[
                            styles.subtitle,
                            { fontSize: text.xs.fontSize },
                          ]}
                        >
                          {connectorState(c)}
                        </Text>
                      </View>
                      {c.description ? (
                        <Text
                          style={[
                            styles.subtitle,
                            { fontSize: text.xs.fontSize },
                          ]}
                        >
                          {c.description}
                        </Text>
                      ) : null}
                      {status === "connected" && (
                        <Text
                          style={[
                            styles.subtitle,
                            { fontSize: text.xs.fontSize },
                          ]}
                        >
                          {using.length
                            ? `Used by ${using.map(humanize).join(", ")}`
                            : "No skill uses this app yet"}
                        </Text>
                      )}
                    </View>
                  );
                })}
              </Panel>
            </View>
          ))}
          <Text style={[styles.subtitle, { fontSize: text.xs.fontSize }]}>
            Connect, disconnect and switch apps on the laptop, under Connectors.
          </Text>
        </>
      )}
    </Page>
  );
}

/**
 * The domain grid (Phase 2): one card per domain (Memory, Productivity, then every Brain
 * folder, so a new folder is a new domain), each listing its skills with a cadence badge.
 * Tapping a skill opens chat with it chosen; the info button shows its instructions.
 */
export function Skills({
  active,
  onUse,
}: {
  active: boolean;
  /** Opens the chat tab after a skill is picked. */
  onUse?: () => void;
}) {
  const { connectors, skills, error, load } = useCatalog(active);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [open, setOpen] = useState<SkillDetail | null>(null);
  const [detailError, setDetailError] = useState("");
  useEffect(() => {
    if (!active) return;
    request<{ folders: Folder[] }>("notes/folders")
      .then((r) => setFolders(r.folders))
      .catch(() => setFolders([])); // the grid still shows the system domains
  }, [active]);
  async function show(name: string) {
    setDetailError("");
    try {
      setOpen(await request<SkillDetail>(`yggdras/skills/${name}`));
    } catch (e) {
      setDetailError(failure(e));
    }
  }
  function use(skill: Skill) {
    pickSkill(skill);
    onUse?.();
  }
  return (
    <Page
      title="Skills"
      subtitle="What Yggdras knows how to do, by area of your life. Tap a skill to use it in chat. Yggdras can turn a routine you describe into a new skill; it is added when you approve the card."
    >
      <ErrorText message={error || detailError} />
      {error && <Button title="Try again" onPress={() => void load()} />}
      {!error && !skills && <Loading />}
      {skills && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {groupByDomain(skills, folders).map(({ domain, skills: own }) => (
            <View
              key={domain.value}
              style={{ flexGrow: 1, flexBasis: "47%", minWidth: 150 }}
            >
              <Panel>
                <View
                  accessibilityRole="header"
                  style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                >
                  <View
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: radius.full,
                      backgroundColor: domain.system
                        ? colors.accent
                        : folderColor(domain.value),
                    }}
                  />
                  <Text
                    style={[
                      styles.text,
                      { flex: 1, fontSize: text.base.fontSize },
                    ]}
                  >
                    {domain.name}
                  </Text>
                </View>
                {!own.length && (
                  <Text
                    style={[styles.subtitle, { fontSize: text.xs.fontSize }]}
                  >
                    No skills yet
                  </Text>
                )}
                {own.map((s) => (
                  <View
                    key={s.name}
                    style={{ flexDirection: "row", alignItems: "center" }}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Use ${humanize(s.name)} in chat`}
                      onPress={() => use(s)}
                      style={({ pressed }) => ({
                        flex: 1,
                        gap: 4,
                        paddingVertical: 6,
                        opacity: pressed ? 0.8 : 1,
                      })}
                    >
                      <Text
                        style={[styles.text, { fontSize: text.sm.fontSize }]}
                      >
                        {humanize(s.name)}
                      </Text>
                      <View style={styles.row}>
                        <CadenceBadge skill={s} />
                        {s.source === "user" && <Tag label="yours" />}
                        {connectorsFor(s, connectors || []).map((t) => (
                          <Tag key={t} label={`${t} connector`} />
                        ))}
                      </View>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${humanize(s.name)}`}
                      onPress={() => void show(s.name)}
                      hitSlop={8}
                    >
                      <Feather name="info" size={18} color={colors.muted} />
                    </Pressable>
                  </View>
                ))}
              </Panel>
            </View>
          ))}
        </View>
      )}
      <Sheet
        visible={!!open}
        title={open ? humanize(open.name) : "Skill"}
        onClose={() => setOpen(null)}
      >
        {open && (
          <>
            <Text style={styles.subtitle}>{open.description}</Text>
            <View style={styles.row}>
              <CadenceBadge skill={open} />
              {open.domains.map((d) => (
                <Tag key={d} label={d} />
              ))}
            </View>
            <Button
              title="Use in chat"
              primary
              onPress={() => {
                setOpen(null);
                use(open);
              }}
            />
            <Panel>
              <Text style={styles.label}>Instructions</Text>
              <Text
                selectable
                style={[
                  styles.text,
                  {
                    fontSize: text.sm.fontSize,
                    lineHeight: text.sm.lineHeight,
                  },
                ]}
              >
                {open.instructions}
              </Text>
            </Panel>
            {!!open.experience?.length && (
              <Panel>
                <Text style={styles.label}>Experience</Text>
                {open.experience.map((lesson, i) => (
                  <Text
                    key={i}
                    style={[styles.text, { fontSize: text.sm.fontSize }]}
                  >
                    {`• ${lesson}`}
                  </Text>
                ))}
              </Panel>
            )}
          </>
        )}
      </Sheet>
    </Page>
  );
}
