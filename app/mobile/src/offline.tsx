import { useEffect, useState } from "react";
import { Feather } from "@expo/vector-icons";
import { Pressable, Text } from "react-native";
import { isReachable, onReachability } from "./api";
import { invalidate } from "./store";
import { color, space, text, touchMin, weight } from "./tokens";

/**
 * Offline banner (2026-12-04): when the application cannot be reached the screens keep
 * showing what was saved on the phone, and this says so. Tapping it tries again.
 */
export function OfflineBanner() {
  const [online, setOnline] = useState(isReachable());
  useEffect(() => onReachability(setOnline), []);
  if (online) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Offline. Showing what was saved. Tap to try again."
      accessibilityLiveRegion="polite"
      onPress={() => invalidate("")}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: space(2),
        minHeight: touchMin,
        paddingHorizontal: space(4),
        backgroundColor: color.warningSurface,
      }}
    >
      <Feather name="wifi-off" size={16} color={color.warning} />
      <Text
        style={[
          text.sm,
          { color: color.text, flex: 1, fontWeight: weight.medium },
        ]}
      >
        Offline · showing what was saved
      </Text>
      <Text style={[text.sm, { color: color.warning }]}>Retry</Text>
    </Pressable>
  );
}
