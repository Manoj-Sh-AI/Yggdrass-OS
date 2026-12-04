import { isStartCall } from "../src/call-api";
import { readFileSync } from "fs";
import { join } from "path";

// The call ringing lives in Kotlin (no JS test can run it); this pins its contract.
// Manoj, 2026-11-28: every call vibrates like a phone call, and rings on sound mode.
const source = readFileSync(
  join(__dirname, "../native/YggdrasCalls.kt"),
  "utf8",
);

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
  expect(source).toContain(
    "if (audio.ringerMode == AudioManager.RINGER_MODE_SILENT) return",
  );
  expect(source).not.toContain(
    "if (audio.ringerMode != AudioManager.RINGER_MODE_NORMAL) return",
  );
  // Sound only on sound mode with both volumes above 0 (2026-12-04); vibrate otherwise.
  expect(source).toContain(
    "audio.ringerMode == AudioManager.RINGER_MODE_NORMAL &&",
  );
  expect(source).toContain("setBypassDnd(false)");
});

it("shows Start and Remove only on a call about something starting", () => {
  expect(isStartCall("Swim session · starts 09:30")).toBe(true);
  expect(isStartCall("Swim session · ends 10:15")).toBe(false);
  expect(isStartCall("Yggdras check-in")).toBe(false);
  expect(isStartCall(undefined)).toBe(false);
});

// Manoj, 2026-12-02: a missed call leaves one counting notification, Call Back left, Later right.
it("shows missed calls as one counting notification with Call Back and Later", () => {
  expect(source).toContain(
    '"You missed a call with Yggdras" else "$count missed calls with Yggdras"',
  );
  expect(source).toMatch(
    /addAction\(0, "Call Back", callBack\)[\s\S]*addAction\(0, "Later", later\)/,
  );
  expect(source).toContain(
    'if (message.data["state"] == "missed") recordMissed(this, id)',
  );
  expect(source).toContain("if (!ids.add(callId)) return");
  expect(source).toContain('Uri.parse("yggdras://calls/callback")');
});

it("Later hides it and shows it again, without ringing, three hours on", () => {
  expect(source).toContain("LATER_MS = 3L * 60 * 60 * 1000");
  expect(source).toContain("SystemClock.elapsedRealtime() + LATER_MS");
  expect(source).toContain("MISSED_AGAIN -> showMissed(context)");
  expect(source).toMatch(
    /NotificationChannel\(MISSED_CHANNEL, "Missed calls", NotificationManager.IMPORTANCE_DEFAULT\)/,
  );
});

// 2026-12-02: the missed-call notification first reused the app-update id (19431), so one
// replaced or cancelled the other. Every fixed notification id must be unique.
it("never shares a fixed notification id with another native notification", () => {
  const updater = readFileSync(
    join(__dirname, "../native/YggdrasUpdater.kt"),
    "utf8",
  );
  const ids = [...(source + updater).matchAll(/\b(19[0-9]{3})\b/g)].map((m) =>
    Number(m[1]),
  );
  const missed = Number(source.match(/MISSED_ID = (\d+)/)?.[1]);
  expect(missed).toBe(19451);
  for (const used of [19421, 19431]) expect(ids).toContain(used); // the others in use
  for (const offset of [0, 1, 2])
    expect([19421, 19431]).not.toContain(missed + offset);
});

// Manoj, 2026-12-04: "even if the sound is 0 it rings loudly". With the ring or notification
// volume at 0 (or vibrate mode) a call vibrates only, on its own soundless channel.
it("vibrates only when the ring or notification volume is 0", () => {
  expect(source).toContain(
    "audio.getStreamVolume(AudioManager.STREAM_RING) > 0",
  );
  expect(source).toContain(
    "audio.getStreamVolume(AudioManager.STREAM_NOTIFICATION) > 0",
  );
  expect(source).toContain("channel.setSound(null, null)");
  expect(source).toContain("if (sound) CHANNEL else QUIET_CHANNEL");
  expect(source).toContain("if (callMaySound(context)) {"); // the in-app ringer too
});

// Manoj, 2026-12-04: the closed-app call screen is a proper call screen: Yggdras, then round
// Decline (left) and Answer (right), in the app's colours; no task details (pushes carry none).
it("shows a phone-call screen when the app is closed", () => {
  expect(source).toContain('this.text = "Yggdras"; textSize = 34f');
  expect(source).toMatch(
    /listOf\("decline", "Decline"[\s\S]*listOf\("answer", "Answer"/,
  );
  expect(source).toContain("setContentView(incomingLayout(this)");
});

// 2026-12-04: quick add uses Android's own date and time dialogs from this module.
it("opens Android's date and time dialogs for quick add", () => {
  expect(source).toContain("@ReactMethod fun pickDate(");
  expect(source).toContain("@ReactMethod fun pickTime(");
  expect(source).toContain("DatePickerDialog(activity");
  expect(source).toContain("TimePickerDialog(activity");
});
