import { readFileSync } from "fs";
import { join } from "path";
import { color, duration, heading, radius, stroke, text, touchMin, weight, kind } from "../src/tokens";

// One design system (decision 20261129-one-design-system-phone-and-web): every phone token
// is a copy of a web value. This fails when either side changes alone.
const web = join(__dirname, "../../web/src");
const tokens = readFileSync(join(web, "styles/tokens.css"), "utf8");
const openAir = readFileSync(join(web, "app/open-air.css"), "utf8");
const has = (css: string, snippet: string) => expect(css.replace(/\s+/g, " ")).toContain(snippet);

it("open-air colours match open-air.css", () => {
  has(openAir, `--bg: ${color.bg};`);
  has(openAir, `--text: ${color.text};`);
  has(openAir, `--muted: ${color.muted};`);
  has(openAir, `--faint: ${color.faint};`);
  has(openAir, `--legacy-accent: ${color.accent};`);
  has(openAir, `background: ${color.accent}; color: ${color.accentInk}; border-color: ${color.accentEdge};`);
  has(openAir, "--glass-rgb: 32, 34, 35;");
  has(openAir, "--glass-alpha: 0.84;");
  expect(color.glass).toBe("rgba(32, 34, 35, 0.84)");
  has(openAir, `--glass-border: ${color.glassBorder};`);
  has(openAir, `--surface-low: ${color.surfaceLow};`);
  has(openAir, `--control-fill: ${color.control};`);
  has(openAir, `--control-border: ${color.controlBorder};`);
  has(openAir, `--focus-ring: ${color.focus};`);
  has(openAir, `.button { background: ${color.buttonFill}; border-color: ${color.buttonBorder};`);
  has(openAir, `background: ${color.selected};`);
  has(tokens, "--hairline-ink: #dedcd1;");
  has(tokens, `--scrim: ${color.scrim};`);
  has(tokens, "--hairline: color-mix(in oklab, var(--hairline-ink) 15%, transparent);");
  expect(color.hairline).toBe("rgba(222, 220, 209, 0.15)");
});

it("status colours, radii, type, weights, durations and touch size match tokens.css", () => {
  for (const [name, value] of [
    ["danger-text", color.danger], ["danger-surface", color.dangerSurface],
    ["success-text", color.success], ["success-surface", color.successSurface],
    ["info-text", color.info], ["info-surface", color.infoSurface],
    ["warning-text", color.warning], ["warning-surface", color.warningSurface],
  ]) has(tokens, `--${name}: ${value};`);
  for (const [name, value] of Object.entries(kind)) has(tokens, `--kind-${name}: ${value};`);
  for (const [name, value] of Object.entries(radius))
    if (name !== "full") has(tokens, `--radius-${name}: ${value}px;`);
  for (const [name, value] of Object.entries(text)) has(tokens, `--text-${name}: ${value.fontSize}px;`);
  has(tokens, `--font-weight-normal: ${weight.normal};`);
  has(tokens, `--font-weight-semibold: ${weight.semibold};`);
  for (const [name, value] of Object.entries(duration)) has(tokens, `--duration-${name}: ${value}ms;`);
  has(tokens, `--touch-min: ${touchMin}px;`);
  has(tokens, `--stroke: ${stroke}px;`);
  has(openAir, `letter-spacing: ${heading.letterSpacing}px; text-shadow: 0 ${heading.textShadowOffset.height}px ${heading.textShadowRadius}px ${heading.textShadowColor}`);
});
