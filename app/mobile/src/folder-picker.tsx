import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type Folder } from "./api";
import { asFolder, folderColor } from "./folder-colors";
import { color, radius, space, text, touchMin, weight } from "./tokens";
import { styles } from "./ui";

/** Choose the folder a task or event belongs to; its dot is the folder's graph colour. */
export function FolderPicker({
  value,
  onChange,
}: {
  value: string | null | undefined;
  onChange: (folder: string) => void;
}) {
  const [folders, setFolders] = useState<Folder[]>([]);
  useEffect(() => {
    void api
      .folders()
      .then(setFolders)
      .catch(() => setFolders([]));
  }, []);
  const current = asFolder(value);
  const label = (f: Folder) =>
    f.value === "cross"
      ? "No folder"
      : f.name.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
  return (
    <View>
      <Text style={styles.label}>Folder</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={local.row}
      >
        {folders.map((f) => {
          const on = current === f.value;
          return (
            <Pressable
              key={f.value}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={label(f)}
              onPress={() => onChange(f.value)}
              style={[local.chip, on && local.chipOn]}
            >
              <View
                style={[local.dot, { backgroundColor: folderColor(f.value) }]}
              />
              <Text style={[local.chipText, on && { color: color.text }]}>
                {label(f)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const local = StyleSheet.create({
  row: { gap: space(2), paddingVertical: space(1) },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(2),
    minHeight: touchMin,
    paddingHorizontal: space(3),
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: color.buttonBorder,
    backgroundColor: color.buttonFill,
  },
  chipOn: { backgroundColor: color.selected, borderColor: color.accentEdge },
  dot: { width: space(3), height: space(3), borderRadius: radius.full },
  chipText: { ...text.sm, color: color.muted, fontWeight: weight.medium },
});
