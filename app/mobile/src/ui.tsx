import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { Feather } from "@expo/vector-icons";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  findNodeHandle,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Scenery } from "./scenery";
import {
  color,
  heading,
  radius,
  space,
  text,
  touchMin,
  weight,
} from "./tokens";

/** The phone's palette, from the shared token layer (src/tokens.ts mirrors the web). */
export const colors = {
  bg: color.bg,
  glass: color.glass,
  glassStrong: color.surfaceLow,
  glassBorder: color.glassBorder,
  line: color.hairline,
  control: color.control,
  controlBorder: color.controlBorder,
  buttonFill: color.buttonFill,
  buttonBorder: color.buttonBorder,
  text: color.text,
  muted: color.muted,
  faint: color.faint,
  accent: color.accent,
  ink: color.accentInk,
  error: color.danger,
};
export const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  screen: { flex: 1, backgroundColor: "transparent" },
  content: {
    padding: space(4),
    paddingTop: space(5),
    paddingBottom: space(8),
    gap: space(3),
  },
  title: {
    ...text["2xl"],
    fontWeight: weight.normal,
    color: colors.text,
    ...heading,
  },
  subtitle: { ...text.sm, color: colors.muted },
  text: { ...text.base, color: colors.text },
  label: {
    ...text.xs,
    fontWeight: weight.medium,
    color: colors.muted,
    marginBottom: space(1.5),
  },
  panel: {
    backgroundColor: colors.glass,
    borderColor: colors.glassBorder,
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: space(4),
    gap: space(3),
  },
  input: {
    backgroundColor: colors.control,
    borderWidth: 1,
    borderColor: colors.controlBorder,
    borderRadius: radius.xl,
    paddingHorizontal: space(3.5),
    paddingVertical: space(2.75),
    color: colors.text,
    ...text.base,
    minHeight: touchMin,
  },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space(2),
  },
  button: {
    minHeight: touchMin,
    borderRadius: radius.xl,
    paddingHorizontal: space(4),
    paddingVertical: space(2.75),
    flexDirection: "row",
    gap: space(2),
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.buttonBorder,
    backgroundColor: colors.buttonFill,
  },
  buttonText: { ...text.sm, fontWeight: weight.medium, color: colors.text },
  error: { ...text.sm, color: colors.error },
});
export function Button({
  title,
  onPress,
  disabled = false,
  primary = false,
  accessibilityLabel,
  icon,
}: {
  title: string;
  /** A Feather icon before the label (Apple: icon + word, never colour alone). */
  icon?: ComponentProps<typeof Feather>["name"];
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
      accessibilityState={{ disabled }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        primary && {
          backgroundColor: colors.accent,
          borderColor: color.accentEdge,
        },
        pressed && !disabled && { transform: [{ scale: 0.98 }], opacity: 0.85 },
        disabled && { opacity: 0.45 },
      ]}
    >
      {icon && (
        <Feather
          name={icon}
          size={16}
          color={primary ? colors.ink : colors.text}
        />
      )}
      <Text style={[styles.buttonText, primary && { color: colors.ink }]}>
        {title}
      </Text>
    </Pressable>
  );
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        {...props}
        accessibilityLabel={label}
        placeholderTextColor={colors.faint}
        style={[
          styles.input,
          props.multiline && { minHeight: 100, textAlignVertical: "top" },
          props.style,
        ]}
      />
    </View>
  );
}
export function Panel({ children }: { children: ReactNode }) {
  return <View style={styles.panel}>{children}</View>;
}
export function Page({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
    >
      <View>
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        {subtitle && (
          <Text style={[styles.subtitle, { marginTop: 6 }]}>{subtitle}</Text>
        )}
      </View>
      {children}
    </ScrollView>
  );
}
export function ErrorText({ message }: { message: string }) {
  return message ? (
    <Text
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={styles.error}
    >
      {message}
    </Text>
  ) : null;
}
export function Loading() {
  return (
    <ActivityIndicator accessibilityLabel="Loading" color={colors.accent} />
  );
}
export function Sheet({
  title,
  visible,
  onClose,
  children,
}: {
  title: string;
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  // A sheet is its own window, outside the app's keyboard padding (2026-12-02): it pads
  // itself and scrolls the field being typed in to just above the keyboard.
  const scroll = useRef<ScrollView>(null);
  useEffect(() => {
    if (!visible) return;
    const sub = Keyboard.addListener("keyboardDidShow", () => {
      const field = TextInput.State.currentlyFocusedInput();
      const handle = field
        ? findNodeHandle(
            field as unknown as Parameters<typeof findNodeHandle>[0],
          )
        : null;
      if (handle && scroll.current)
        scroll.current.scrollResponderScrollNativeHandleToKeyboard(
          handle,
          space(6),
          true,
        );
    });
    return () => sub.remove();
  }, [visible]);
  return (
    <Modal
      visible={visible}
      onRequestClose={onClose}
      animationType="fade"
      presentationStyle="fullScreen"
    >
      <View style={styles.root}>
        <Scenery />
        <SafeAreaView style={styles.screen}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
            <ScrollView
              ref={scroll}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.content}
            >
              <View style={[styles.row, { justifyContent: "space-between" }]}>
                <Text
                  accessibilityRole="header"
                  style={[styles.title, { flex: 1 }]}
                >
                  {title}
                </Text>
                <Button title="Close" onPress={onClose} />
              </View>
              {children}
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
