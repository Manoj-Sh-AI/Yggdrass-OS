import { useEffect, useState } from "react";
import { Keyboard } from "react-native";

/**
 * Whether the on-screen keyboard is open (Manoj, 2026-12-02: "when I type, the keypad hides
 * it"). Android 15+ draws apps edge to edge and no longer resizes the window for the
 * keyboard, so screens make room themselves: the tab bar hides while typing, and
 * KeyboardAvoidingView pads the rest.
 */
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setOpen(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return open;
}
