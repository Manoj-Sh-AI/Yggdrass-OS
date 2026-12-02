import { createElement, useEffect, useState } from "react";
import { Keyboard, Platform, View } from "react-native";

/**
 * The on-screen keyboard's height while it is open, else 0 (Manoj, 2026-12-02: "when I
 * type, the keypad hides it"). Android 15+ draws apps edge to edge and no longer resizes
 * the window for the keyboard, so screens pad themselves by exactly this much.
 * KeyboardAvoidingView was tried first: on edge-to-edge Android it left a gap under the
 * tab bar after the keyboard closed.
 */
export function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", (e) =>
      setHeight(e.endCoordinates.height),
    );
    const hide = Keyboard.addListener("keyboardDidHide", () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

/**
 * Space at the bottom of a screen as tall as the keyboard, so content ends just above it.
 * Android reports the keyboard's height above the navigation bar, which the safe area
 * already keeps clear (measured on the phone, 2026-12-02). Android only: iOS keeps
 * KeyboardAvoidingView, which works there.
 */
export function KeyboardSpacer() {
  const height = useKeyboardHeight();
  if (Platform.OS !== "android" || height === 0) return null;
  return createElement(View, { style: { height } });
}

/** Whether the keyboard is open: the tab bar steps aside while typing. */
export function useKeyboardOpen() {
  return useKeyboardHeight() > 0;
}
