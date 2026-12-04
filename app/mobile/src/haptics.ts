import * as Haptics from "expo-haptics";

/**
 * Small taps you can feel (2026-12-04): a tick when something is done or added, a soft
 * bump on a selection. Best effort: a phone without a vibrator simply stays still.
 */
export const feel = {
  done: () =>
    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success,
    ).catch(() => {}),
  select: () => void Haptics.selectionAsync().catch(() => {}),
};
