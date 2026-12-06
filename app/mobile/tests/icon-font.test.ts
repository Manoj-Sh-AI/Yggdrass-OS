import { readFileSync } from "node:fs";
import { join } from "node:path";
import config from "../app.config";

// 2026-12-06, Galaxy A16 on Android 16: every Feather icon rendered empty because the
// font was only loaded at runtime. It now ships in the APK as family "feather".
test("the Feather icon font is embedded in the build as family feather", () => {
  const plugin = (config.plugins ?? []).find(
    (p) => Array.isArray(p) && p[0] === "expo-font",
  ) as [string, { fonts: string[] }] | undefined;
  expect(plugin?.[1].fonts).toContain("./assets/fonts/feather.ttf");
  const shipped = readFileSync(join(__dirname, "../assets/fonts/feather.ttf"));
  const vendor = readFileSync(
    require.resolve("@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Feather.ttf"),
  );
  expect(shipped.equals(vendor)).toBe(true); // same glyphs as the icon map
});
