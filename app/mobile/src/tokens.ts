/**
 * The phone's design tokens: the same closed set the web uses (decision
 * rationale/decisions/20261129-one-design-system-phone-and-web.md). Every value here is a
 * copy of one in app/web/src/styles/tokens.css or app/web/src/app/open-air.css, and
 * tests/tokens.test.ts fails if they drift apart. Never add a value here that the web does
 * not have: a missing value is Manoj's decision (AGENTS.md).
 */

/** Open-air theme (open-air.css): the look the web shows over the scenery. */
export const color = {
  bg: "#232b2d", // --bg
  text: "#f6f5ed", // --text
  muted: "#cbd2cc", // --muted
  faint: "#bec8c0", // --faint
  accent: "#dce2cf", // --legacy-accent (.button.primary background)
  accentInk: "#29342c", // .button.primary color
  accentEdge: "#ecf0df", // .button.primary border-color
  glass: "rgba(32, 34, 35, 0.84)", // --glass-fill (--glass-rgb, --glass-alpha)
  glassBorder: "rgba(238, 242, 229, 0.22)", // --glass-border
  surfaceLow: "#272e30", // --surface-low
  control: "#303b3b", // --control-fill
  controlBorder: "#8c9990", // --control-border
  focus: "#ece7d1", // --focus-ring
  buttonFill: "#ffffff07", // .button background
  buttonBorder: "#c8d3c659", // .button border-color
  selected: "#ffffff16", // .planning-tabs [aria-selected] background
  hairline: "rgba(222, 220, 209, 0.15)", // --hairline: --hairline-ink #dedcd1 at 15%
  /** Status text and surfaces (tokens.css); always pair with an icon or a word. */
  danger: "#ee8884", // --danger-text
  dangerSurface: "#602a28", // --danger-surface
  success: "#7ab948", // --success-text
  successSurface: "#1b4614", // --success-surface
  info: "#80aadd", // --info-text
  infoSurface: "#253e5f", // --info-surface
  warning: "#d1a041", // --warning-text
  warningSurface: "#483a0f", // --warning-surface
  /** Behind a sheet (tokens.css --scrim). */
  scrim: "rgba(0, 0, 0, 0.66)", // --scrim
} as const;

/** Item kinds (tokens.css --kind-*; Manoj, 2026-12-05): Okabe-Ito, colour-blind safe. Tasks
 * stay neutral. Always paired with a kind icon or word. */
export const kind = {
  event: "#56b4e9", // --kind-event
  routine: "#009e73", // --kind-routine
  call: "#cc79a7", // --kind-call
} as const;

/** Radii (tokens.css --radius-*). */
export const radius = { xs: 4, sm: 6, md: 8, lg: 10, xl: 12, full: 9999 } as const;

/** Type scale (tokens.css --text-*), with line heights as multipliers. */
export const text = {
  xs: { fontSize: 12, lineHeight: 12 * 1.4 },
  sm: { fontSize: 14, lineHeight: 14 * 1.4 },
  base: { fontSize: 16, lineHeight: 16 * 1.4 },
  lg: { fontSize: 20, lineHeight: 20 * 1.25 },
  xl: { fontSize: 24, lineHeight: 24 * 1.25 },
  "2xl": { fontSize: 28, lineHeight: 28 * 1.1 },
  "3xl": { fontSize: 36, lineHeight: 36 * 1 },
} as const;

/** Font weights (tokens.css --font-weight-*). Never 300: too thin on dark backgrounds. */
export const weight = {
  normal: "400",
  medium: "500",
  semibold: "600",
  bold: "700",
} as const;

/** Spacing: Tailwind's 4px unit, as the web inherits it. space(4) = 16. */
export const space = (steps: number) => steps * 4;

/** Durations in ms (tokens.css --duration-*). */
export const duration = {
  xshort: 100,
  short: 150,
  medium: 200,
  long: 250,
} as const;

/** Smallest touch target (tokens.css --touch-min; Manoj, 2026-11-29: Android's 48dp). */
export const touchMin = 48;

/** Line width for checkboxes and progress rings (tokens.css --stroke; Manoj, 2026-11-29). */
export const stroke = 1.5;

/** Page titles over the scenery (open-air.css .page-intro h1): legible, not a glow. */
export const heading = {
  letterSpacing: -1.1,
  textShadowColor: "#14292c80",
  textShadowOffset: { width: 0, height: 2 },
  textShadowRadius: 20,
} as const;
