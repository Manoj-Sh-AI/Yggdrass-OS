import { expect, it } from "vitest";
import { asFolder, folderColor, folderHue } from "../src/lib/folder-colors";

it("gives new folders stable, well-spread hues that depend only on their number", () => {
  const hues = [20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31].map(folderHue);
  expect(hues).toEqual([90, 238, 65, 293, 110, 128, 195, 253, 310, 348, 55, 163]);
});

it("colours life areas like the graph, new folders by hue, and anything else as Cross", () => {
  expect(folderColor("04-learning")).toBe("hsl(40, 55%, 55%)");
  expect(folderColor("20-yggdras-log")).toBe("hsl(90, 55%, 55%)");
  expect(folderColor("21-journal")).toBe("hsl(238, 55%, 55%)");
  expect(folderColor("cross")).toBe("hsl(220, 8%, 55%)");
  expect(folderColor(undefined)).toBe("hsl(220, 8%, 55%)");
  expect(asFolder("work")).toBe("cross");
  expect(asFolder("21-journal")).toBe("21-journal");
});
