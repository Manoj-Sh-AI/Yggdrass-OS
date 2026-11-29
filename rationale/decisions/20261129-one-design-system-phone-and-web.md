# One design system for the phone and the web; calls get Start and Remove buttons

Date: 2026-11-29. Decided by Manoj (in-session answers), recorded by Claude.
Evidence: `reports/App design skills and aesthetics.md` (Apple HIG, 18+ GitHub design skills,
best-in-class call/task/calendar/chat apps, ADHD and accessibility research).

## Decisions

1. **One token layer.** The phone app stops keeping its own hand-copied palette
   (`app/mobile/src/ui.tsx` `colors`). Its values come from one module,
   `app/mobile/src/tokens.ts`, which mirrors the web's `tokens.css` and the open-air theme
   (`open-air.css`) value for value; a test fails if the two drift apart. New values still
   need Manoj's approval (AGENTS.md).
2. **The glass look stays** (chosen over retiring it from content panels).
3. **48dp minimum touch target** for every tappable element (Android's guidance, above
   Apple's 44pt). New token `--touch-min: 48px`; visuals may be smaller with padding.
4. **Call buttons use the accent and neutrals, not green/red.** After answering, the call
   screen shows **Start** (primary, accent) and **Remove** (neutral, icon and label). End is
   the only danger-coloured control and always carries an icon and a label. Colour is never
   the only signal (colour-blind safe). The system's own incoming-call notification keeps
   Answer/Decline, which Android does not let apps relabel.

## Why

- Two palettes drift; the research's strongest consensus is "values come from one fixed
  scale, never raw hex" (Apple HIG; ui-ux-pro-max, impeccable, baseline-ui, unslop).
- Red/green-only status fails colour-blind users (WCAG 1.4.1; Okabe-Ito guidance).
- For an ADHD user the call's job is one clear next action: Start, or Remove. Buttons let
  him act without finding words, and the voice stays available.
