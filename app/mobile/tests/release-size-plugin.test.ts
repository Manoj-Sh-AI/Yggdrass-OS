// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require("../plugins/with-release-size");

type Item = { type: string; key?: string; value?: string };

test("turns on code and resource shrinking for release builds, once", () => {
  const items: Item[] = [
    {
      type: "property",
      key: "android.enableMinifyInReleaseBuilds",
      value: "false",
    },
  ];
  plugin.applyProperties(items);
  plugin.applyProperties(items);
  const values = Object.fromEntries(items.map((i) => [i.key, i.value]));
  expect(values).toEqual({
    "android.enableMinifyInReleaseBuilds": "true",
    "android.enableShrinkResourcesInReleaseBuilds": "true",
  });
  expect(items).toHaveLength(2);
});

test("keeps WebRTC's JNI classes, added once", () => {
  const once = plugin.applyRules("# template rules\n");
  expect(plugin.applyRules(once)).toBe(once);
  expect(once).toContain("-keep class livekit.org.webrtc.** { *; }");
  expect(once).toContain("-dontwarn livekit.org.jni_zero.JniZeroJni");
  expect(once.startsWith("# template rules")).toBe(true);
});
