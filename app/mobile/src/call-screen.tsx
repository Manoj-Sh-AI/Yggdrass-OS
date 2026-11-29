import { Feather } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Scenery } from "./scenery";
import { color, radius, space, text, touchMin, weight } from "./tokens";
import { ErrorText, styles } from "./ui";

/**
 * The call screen (decision 20261129-one-design-system-phone-and-web): who is calling, what
 * the call is about, then one clear next action. Before answering: Decline (neutral) and
 * Answer (accent). After answering: Start (accent) and Remove (neutral) above Mute, Speaker
 * and End. End is the only danger-coloured control, and every control has an icon and a
 * word, so colour is never the only signal. Every target is at least 48dp.
 */
type Icon = ComponentProps<typeof Feather>["name"];

export type CallControl = {
  label: string;
  icon: Icon;
  tone?: "accept" | "end" | "plain";
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
};

export type CallAction = {
  label: string;
  icon: Icon;
  primary?: boolean;
  disabled?: boolean;
  onPress: () => void;
};

export function CallScreen({
  visible,
  heading,
  reason,
  status,
  since,
  actions = [],
  outcome,
  controls,
  error,
}: {
  visible: boolean;
  heading: string;
  reason: string;
  status: string;
  since?: number;
  actions?: CallAction[];
  /** What a tap did ("Started", "Removed"): shown in place of the buttons. */
  outcome?: string;
  controls: CallControl[];
  error?: string;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!visible || !since) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [visible, since]);
  const elapsed = since ? Math.max(0, Math.floor((now - since) / 1000)) : 0;
  const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
      onRequestClose={() => {}}
    >
      <View style={styles.root}>
        <Scenery />
        <SafeAreaView style={[styles.screen, local.frame]}>
          <View style={local.who}>
            <Text style={local.heading}>{heading}</Text>
            <View style={local.avatar} accessibilityElementsHidden>
              <Text style={local.avatarText}>Y</Text>
            </View>
            <Text accessibilityRole="header" style={local.name}>
              Yggdras
            </Text>
            <View style={local.card}>
              <Feather name="calendar" size={18} color={color.muted} />
              <Text style={local.reason} numberOfLines={3}>
                {reason}
              </Text>
            </View>
            <Text accessibilityLiveRegion="polite" style={local.status}>
              {since ? `${status} · ${clock}` : status}
            </Text>
            <ErrorText message={error || ""} />
          </View>
          <View style={local.bottom}>
            {outcome ? (
              <View
                style={local.outcome}
                accessibilityLiveRegion="polite"
                accessibilityRole="text"
              >
                <Feather name="check" size={20} color={color.success} />
                <Text style={local.outcomeText}>{outcome}</Text>
              </View>
            ) : (
              actions.length > 0 && (
                <View style={local.actions}>
                  {actions.map((a) => (
                    <Pressable
                      key={a.label}
                      accessibilityRole="button"
                      accessibilityLabel={a.label}
                      accessibilityState={{ disabled: !!a.disabled }}
                      disabled={a.disabled}
                      onPress={a.onPress}
                      style={({ pressed }) => [
                        local.action,
                        a.primary && local.actionPrimary,
                        pressed && !a.disabled && local.pressed,
                        a.disabled && local.disabled,
                      ]}
                    >
                      <Feather
                        name={a.icon}
                        size={20}
                        color={a.primary ? color.accentInk : color.text}
                      />
                      <Text
                        style={[
                          local.actionText,
                          a.primary && { color: color.accentInk },
                        ]}
                      >
                        {a.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )
            )}
            <View style={local.controls}>
              {controls.map((c) => (
                <View key={c.label} style={local.control}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={c.label}
                    accessibilityState={{
                      disabled: !!c.disabled,
                      selected: !!c.active,
                    }}
                    disabled={c.disabled}
                    onPress={c.onPress}
                    style={({ pressed }) => [
                      local.round,
                      c.tone === "accept" && local.accept,
                      c.tone === "end" && local.end,
                      c.active && local.on,
                      pressed && !c.disabled && local.pressed,
                      c.disabled && local.disabled,
                    ]}
                  >
                    <Feather
                      name={c.icon}
                      size={24}
                      color={
                        c.tone === "accept" || c.tone === "end" || c.active
                          ? color.accentInk
                          : color.text
                      }
                    />
                  </Pressable>
                  <Text style={local.label}>{c.label}</Text>
                </View>
              ))}
            </View>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const ROUND = 64; // above the 48dp minimum: the call's main controls

const local = StyleSheet.create({
  frame: {
    justifyContent: "space-between",
    paddingHorizontal: space(6),
    paddingBottom: space(8),
  },
  who: { alignItems: "center", gap: space(3), paddingTop: space(14) },
  heading: { ...text.sm, color: color.muted, fontWeight: weight.medium },
  avatar: {
    width: 96,
    height: 96,
    borderRadius: radius.full,
    marginVertical: space(3),
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.accent,
    borderWidth: 1,
    borderColor: color.accentEdge,
  },
  avatarText: { fontSize: 40, color: color.accentInk, fontWeight: weight.semibold },
  name: {
    fontSize: 34,
    lineHeight: 34 * 1.15,
    color: color.text,
    fontWeight: weight.normal,
    textAlign: "center",
  },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(3),
    marginTop: space(3),
    paddingHorizontal: space(4),
    paddingVertical: space(3),
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: color.glassBorder,
    backgroundColor: color.glass,
    maxWidth: "100%",
  },
  reason: { ...text.base, color: color.text, flexShrink: 1 },
  status: {
    ...text.sm,
    color: color.muted,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  bottom: { gap: space(4) },
  actions: { flexDirection: "row", gap: space(3) },
  action: {
    flex: 1,
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space(2),
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: color.buttonBorder,
    backgroundColor: color.glass,
  },
  actionPrimary: { backgroundColor: color.accent, borderColor: color.accentEdge },
  actionText: { ...text.base, color: color.text, fontWeight: weight.semibold },
  outcome: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space(2),
    minHeight: 56,
  },
  outcomeText: { ...text.base, color: color.text, fontWeight: weight.medium },
  controls: {
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "flex-start",
    paddingVertical: space(4),
    paddingHorizontal: space(2),
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: color.glassBorder,
    backgroundColor: color.glass,
  },
  control: { alignItems: "center", gap: space(2), minWidth: touchMin + space(4) },
  round: {
    width: ROUND,
    height: ROUND,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: color.buttonBorder,
    backgroundColor: color.buttonFill,
  },
  accept: { backgroundColor: color.accent, borderColor: color.accentEdge },
  end: { backgroundColor: color.danger, borderColor: color.danger },
  on: { backgroundColor: color.accent, borderColor: color.accentEdge },
  pressed: { opacity: 0.8, transform: [{ scale: 0.97 }] },
  disabled: { opacity: 0.4 },
  label: { ...text.xs, color: color.muted },
});
