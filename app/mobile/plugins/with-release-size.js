const fs = require("fs");
const path = require("path");
const {
  withDangerousMod,
  withGradleProperties,
} = require("expo/config-plugins");

// Release APKs shrink their code and resources with R8 (2026-11-29): measured on the
// arm64 release build, 56.3 MB -> 44.5 MB (app code 15.5 MB -> 4.4 MB). LiveKit's WebRTC
// is reached from native code over JNI, so its classes are kept whole.
const MARKER = "# yggdras-release-size";
const RULES = `
${MARKER}
-keep class livekit.org.webrtc.** { *; }
-keep class livekit.org.jni_zero.** { *; }
-keep class io.livekit.** { *; }
-keep class com.oney.WebRTCModule.** { *; }
-dontwarn livekit.org.jni_zero.JniZeroJni
`;
const PROPERTIES = {
  "android.enableMinifyInReleaseBuilds": "true",
  "android.enableShrinkResourcesInReleaseBuilds": "true",
};

function applyProperties(items) {
  for (const [key, value] of Object.entries(PROPERTIES)) {
    const found = items.find((i) => i.type === "property" && i.key === key);
    if (found) found.value = value;
    else items.push({ type: "property", key, value });
  }
  return items;
}

function applyRules(text) {
  return text.includes(MARKER) ? text : text.trimEnd() + "\n" + RULES;
}

module.exports = function withReleaseSize(config) {
  config = withGradleProperties(config, (c) => {
    c.modResults = applyProperties(c.modResults);
    return c;
  });
  return withDangerousMod(config, [
    "android",
    (c) => {
      const file = path.join(
        c.modRequest.platformProjectRoot,
        "app",
        "proguard-rules.pro",
      );
      const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
      fs.writeFileSync(file, applyRules(text));
      return c;
    },
  ]);
};
module.exports.applyProperties = applyProperties;
module.exports.applyRules = applyRules;
