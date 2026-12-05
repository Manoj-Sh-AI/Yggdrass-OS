import { useEffect, useRef } from "react";
import { Pressable, Text, View } from "react-native";
import { color, radius, space, text } from "./tokens";
import { colors, styles } from "./ui";

/**
 * Domains and dynamic skills (Phase 2, rationale/decisions/20261205-agentic-os-skills.md).
 * A skill's `area` is its domain: a Brain folder value or one of the two system domains.
 * Picking a skill (the Skills page, or "/" in the composer) sends it as `skill` on the next
 * chat message; Yggdras loads it before anything else.
 */
export type Skill = {
  name: string;
  description: string;
  domains: string[];
  area?: string;
  cadence?: "on-demand" | "scheduled";
  schedule?: string | null;
  input?: string | null;
  source?: "file" | "user";
};
export type Domain = { value: string; name: string; system: boolean };

export const SYSTEM_DOMAINS: Domain[] = [
  { value: "memory", name: "Memory", system: true },
  { value: "productivity", name: "Productivity", system: true },
];

export const skillTitle = (name: string) => {
  const words = name.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** Every domain with its skills: system domains first, then the folders in their order.
 * A skill whose folder is gone stays visible under "Other". */
export function groupByDomain(
  skills: Skill[],
  folders: { value: string; name: string }[],
) {
  const domains: Domain[] = [
    ...SYSTEM_DOMAINS,
    ...folders.map((f) => ({ value: f.value, name: f.name, system: false })),
  ];
  const known = new Set(domains.map((d) => d.value));
  const groups = domains.map((domain) => ({
    domain,
    skills: skills.filter((s) => (s.area || "productivity") === domain.value),
  }));
  const other = skills.filter((s) => !known.has(s.area || "productivity"));
  if (other.length)
    groups.push({
      domain: { value: "other", name: "Other", system: true },
      skills: other,
    });
  return groups;
}

export const cadenceLabel = (s: Skill) =>
  s.cadence === "scheduled"
    ? `Scheduled${s.schedule ? ` · ${s.schedule.replace("first-call", "first call")}` : ""}`
    : "On demand";

/** The skills a draft starting with "/" asks for; null when the draft is not a "/" query. */
export function slashMatches(draft: string, skills: Skill[]) {
  const query = /^\/([a-z0-9-]*)$/i.exec(draft.trim());
  if (!query) return null;
  const q = query[1].toLowerCase();
  return skills.filter(
    (s) => s.name.includes(q) || s.description.toLowerCase().includes(q),
  );
}

/** One picked skill travels from the Skills page to the chat composer. */
let pending: Skill | null = null;
const listeners = new Set<(skill: Skill) => void>();
export function pickSkill(skill: Skill) {
  pending = skill;
  listeners.forEach((listener) => listener(skill));
}
export function useSkillPick(onPick: (skill: Skill) => void) {
  const handler = useRef(onPick);
  handler.current = onPick;
  useEffect(() => {
    const listener = (skill: Skill) => {
      pending = null;
      handler.current(skill);
    };
    if (pending) listener(pending);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
}

export function CadenceBadge({ skill }: { skill: Skill }) {
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: colors.line,
        backgroundColor: color.selected,
        borderRadius: radius.md,
        paddingHorizontal: space(2),
        paddingVertical: space(0.5),
      }}
    >
      <Text style={{ color: colors.text, fontSize: text.xs.fontSize }}>
        {cadenceLabel(skill)}
      </Text>
    </View>
  );
}

/** The "/" list above the composer. */
export function SlashList({
  matches,
  onPick,
}: {
  matches: Skill[];
  onPick: (skill: Skill) => void;
}) {
  if (!matches.length)
    return <Text style={styles.subtitle}>No skill matches.</Text>;
  return (
    <View accessibilityLabel="Skills" style={{ gap: space(1) }}>
      {matches.slice(0, 6).map((s) => (
        <Pressable
          key={s.name}
          accessibilityRole="button"
          accessibilityLabel={`Use ${skillTitle(s.name)}`}
          onPress={() => onPick(s)}
          style={({ pressed }) => ({
            padding: space(2),
            borderRadius: radius.md,
            backgroundColor: pressed ? color.selected : "transparent",
          })}
        >
          <Text style={[styles.text, { fontSize: text.sm.fontSize }]}>
            /{s.name}
          </Text>
          <Text
            numberOfLines={1}
            style={[styles.subtitle, { fontSize: text.xs.fontSize }]}
          >
            {s.description}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
