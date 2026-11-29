import { isStartCall } from "../src/call-api";
import { readFileSync } from "fs";
import { join } from "path";

// The call ringing lives in Kotlin (no JS test can run it); this pins its contract.
// Manoj, 2026-11-28: every call vibrates like a phone call, and rings on sound mode.
const source = readFileSync(join(__dirname, "../native/YggdrasCalls.kt"), "utf8");

it("rings on a new channel with a phone-call vibration, and retires the old one", () => {
  expect(source).toContain('private const val CHANNEL = "yggdras-calls-v4"');
  expect(source).toMatch(/RETIRED_CHANNELS = listOf\([^)]*"yggdras-calls-v3"/);
  expect(source).toContain("RING_VIBRATION = longArrayOf(0, 1000, 1000)");
  expect(source).toContain("channel.vibrationPattern = RING_VIBRATION");
  expect(source).toContain("channel.enableVibration(true)");
});

it("keeps ringing and vibrating until the call is handled", () => {
  expect(source).toContain("Notification.FLAG_INSISTENT");
  expect(source).toContain("VibrationEffect.createWaveform(RING_VIBRATION, 0)"); // 0 = repeat
  expect(source).toContain("vibrator?.cancel()");
});

it("vibrates on vibrate mode; only silent mode and Do Not Disturb keep it quiet", () => {
  expect(source).toContain("if (audio.ringerMode == AudioManager.RINGER_MODE_SILENT) return");
  expect(source).not.toContain("if (audio.ringerMode != AudioManager.RINGER_MODE_NORMAL) return");
  expect(source).toContain("if (audio.ringerMode == AudioManager.RINGER_MODE_NORMAL) {");
  expect(source).toContain("setBypassDnd(false)");
});


it("shows Start and Remove only on a call about something starting", () => {
  expect(isStartCall("Swim session · starts 09:30")).toBe(true);
  expect(isStartCall("Swim session · ends 10:15")).toBe(false);
  expect(isStartCall("Yggdras check-in")).toBe(false);
  expect(isStartCall(undefined)).toBe(false);
});
