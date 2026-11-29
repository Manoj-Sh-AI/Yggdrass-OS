# Make Yggdras calm, legible and impossible to miss

Apple's guidance, the design skills on GitHub, the best current apps and the ADHD and accessibility research all point the same way for Yggdras. Use a restrained, neutral dark interface built from a few fixed values. Give each screen one obvious next action, keep time visible as "time remaining", and offer undo instead of confirmation dialogs. Keep motion short and optional. On the reminder call, the system's Answer and Decline come first, then the app's own Start and Remove. The numbers are settled and carry over from iOS to Android: **48 dp touch targets (44 pt on iOS), 4.5:1 contrast for text and 3:1 for controls, text that still works at 200% scale, and type no smaller than 11–12**. What isn't settled is the ADHD-specific part. **No controlled trial isolates any single UI pattern, such as a visual timer or a single next action, as helping adults with ADHD.** So those rules rest on W3C cognitive-accessibility guidance, interview studies and app convergence, not on outcome data. I also checked the current code, and four findings change the work. The web token layer mostly passes, but `--text-3` on `--surface-3` measures **4.05:1, below AA**. The mobile app keeps its own separate "open-air" palette in `app/mobile/src/ui.tsx`, with raw hex values, a glow-like heading text shadow and 44–46 px buttons. The call screen hard-codes a green Answer and a red End. And the token layer still carries a glass blur (`--panel-blur`) that Apple and the skills say should never sit in content. The checklist at the end marks which fixes need Manoj to approve new token values.

## Four bodies of evidence converge on "few values, one accent, quiet motion"

The sources come from very different places but agree on more than they disagree. Apple's Human Interface Guidelines (HIG) are mostly qualitative, but the few hard numbers they give are the same ones WCAG and Android use. Those are a **44×44 pt default hit region with a 28 pt minimum**, about **12 pt of padding around bezeled controls and 24 pt around unbezeled ones**, and **17 pt default and 11 pt minimum text** ([HIG Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility); [HIG Typography](https://developer.apple.com/design/human-interface-guidelines/typography)). On colour, Apple asks for contrast "no lower than 4.5:1" in Dark Mode and suggests aiming for **7:1 for small custom-coloured text** ([HIG Dark Mode](https://developer.apple.com/design/human-interface-guidelines/dark-mode)). On motion, it says to make it optional, keep it brief, avoid it on frequent interactions, and "let people cancel motion" ([HIG Motion](https://developer.apple.com/design/human-interface-guidelines/motion)).

The GitHub design-skill ecosystem adds a consensus layer, in which three or more independent skills repeat the same rule. Every value should come from a fixed scale and never a raw literal. Reuse existing primitives. Use one accent per view. Build hierarchy from weight and colour rather than size. Design every state (hover, pressed, focus, disabled, loading, empty, error). Animate only transform and opacity, never `transition: all`. Respect reduced motion. Use 44 pt or 48 dp targets, no emoji as icons, no purple gradients or glows, no tracked all-caps "eyebrow" labels, no nested cards, concentric radii, and one depth strategy. These rules come from, among others, [hallmark](https://github.com/Nutlope/hallmark/blob/main/skills/hallmark/SKILL.md), [baseline-ui](https://github.com/ibelick/ui-skills/blob/main/skills/baseline-ui/SKILL.md), [impeccable](https://github.com/pbakaus/impeccable/blob/main/.agents/skills/impeccable/SKILL.md), [unslop](https://github.com/heydamir/unslop/blob/main/skills/unslop/SKILL.md), [interface-design](https://github.com/Dammyjay93/interface-design/blob/main/.claude/skills/interface-design/SKILL.md) and [Vercel's Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines/blob/main/AGENTS.md). None of them has user-testing data behind its bans. They encode expert taste, and that is how this report weighs them.

The skills disagree on how much motion to use, which easing to use, how to shape the spacing scale, and shadows versus borders. The way through is to ask who wrote each rule and for what kind of product. Taste-skill, the main source of mandatory hover lifts and hero entrances, says it is for "professional company websites" ([taste-skill](https://github.com/Leonxlnx/taste-skill/blob/main/skills/taste-skill/SKILL.md)). The skills written for app UI all lean restrained. Interface-design gives actions repeated "100+×/day" no animation at all. Baseline-ui says "NEVER add animation unless it is explicitly requested" and caps interaction feedback at 200 ms. Unslop asks for "one easing curve and a few durations". Impeccable's "Operate" mode ranks scanability and native expectations above expression. Yggdras is a tool Manoj looks at for hours, and he has asked for a plain look. So **the restrained, app-UI side wins every disagreement**. Some skills tell the agent to create palettes or choose new fonts: Anthropic's frontend-design and taste-skill's "deal, never choose by taste". Those steps conflict with a closed token layer and are excluded.

| Source | Best use for Yggdras | Exclude |
|---|---|---|
| [dickwu/apple-design-skill](https://github.com/dickwu/apple-design-skill) (≈3,971 stars) | Review rubric with five lenses (Accessibility Critical → Writing Medium). Has a React Native mapping and warns against the generated "near-black with one acid-green or vermilion accent" look | Apple-only conventions on an Android-first app |
| [AyushRaj apple-human-interface-skills](https://github.com/AyushRajSinghParihar/apple-human-interface-skills) | Conflict rule: Apple wins on hierarchy, feedback, modality, writing and accessibility; the host platform wins on system back and dialog button order | — |
| [impeccable `audit.native.md`](https://github.com/pbakaus/impeccable/blob/main/.agents/skills/impeccable/reference/audit.native.md) | Scores React Native screens 0–4 on five dimensions: accessibility, performance, theming, platform conformance and adaptivity | Persuade (marketing) mode |
| [unslop](https://github.com/heydamir/unslop/blob/main/skills/unslop/SKILL.md) / [interface-design](https://github.com/Dammyjay93/interface-design/blob/main/.claude/skills/interface-design/SKILL.md) | Dark-theme app rules: depth from surface steps and hairlines, neutral chrome, desaturated status colours | Interface-design's custom easing curve, which would be a new token |
| [OneRedOak design-review](https://github.com/OneRedOak/claude-code-workflows/blob/main/design-review/design-review-agent.md) | Triage labels: Blocker, High, Medium, Nitpick | Inter as the default font |
| [hig-doctor](https://github.com/raintree-technology/hig-doctor) | CI audit for the web views (24 React checks) | React Native coverage, which is only 1 check |

## The numbers that survive the jump from iOS to Android

One iOS point is roughly one Android dp and one React Native layout unit. That makes the HIG's 44 pt equal to 44 RN units, while Android's own floor is **48×48 dp**, which custom elements must set explicitly ([Android accessibility](https://developer.android.com/guide/topics/ui/accessibility/apps)). For an Android-first app, **48 is the floor that satisfies both platforms**, with WCAG 2.2's 24×24 CSS px minimum as the absolute web floor ([Understanding 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)). Contrast thresholds are identical everywhere. Under WCAG 1.4.3, text needs **4.5:1, or 3:1 at 18 pt or 14 pt bold**. Under 1.4.11, UI components and focus indicators need **3:1**. Under 1.4.1, colour can never be the only signal ([WCAG 2.2](https://www.w3.org/TR/WCAG22/)). Text must survive **200% scaling** on both platforms. Android 14 added nonlinear font scaling to 200%, and only text sized in sp responds to it ([Flutter migration note](https://docs.flutter.dev/release/breaking-changes/android-14-nonlinear-text-scaling-migration)). The HIG adds layout advice for large sizes: switch inline layouts to stacked ones, scale meaningful icons with text, and keep truncation to a minimum ([HIG Typography](https://developer.apple.com/design/human-interface-guidelines/typography)).

The existing web type ramp already fits these rules. Its sizes are 12/14/16/20/24/28/36 px, with weights 400/500/600/700. The HIG says to avoid Ultralight, Thin and Light weights ([HIG Typography](https://developer.apple.com/design/human-interface-guidelines/typography)), so the mobile call screen's 300-weight avatar text breaks that rule. Unslop goes further and bans 700–900 headings in app UI. Treat that as taste, not a requirement. One gap matters for chat. The ramp's body line height is 1.4, while chat-reading guidance puts the line height at about **1.6, with a 65–80 character line** ([Setproduct](https://www.setproduct.com/blog/ai-chat-interface-ui-design)). Adopting it would mean a new line-height token.

For the dark surfaces, Material's guidance is to use near-black (#121212) rather than pure black. The background must be dark enough that text on the most elevated surface still passes 4.5:1 ([M2 Dark theme](https://m2.material.io/design/color/dark-theme)). The skills add that on dark themes, depth comes from lighter surface steps and hairlines, not shadows. They also say to desaturate saturated colours so they don't "vibrate" against the dark background ([unslop](https://github.com/heydamir/unslop/blob/main/skills/unslop/SKILL.md); [interface-design](https://github.com/Dammyjay93/interface-design/blob/main/.claude/skills/interface-design/SKILL.md)). Yggdras already follows this, with a four-step ladder `--surface-0` to `--surface-3` (#141413 → #3a3a37) and hairlines mixed from #dedcd1. I measured every text token against every surface with the WCAG formula:

| Text token | surface-0 | surface-1 | surface-2 | surface-3 |
|---|---|---|---|---|
| `--text-1` #faf9f5 | 17.50 | 14.39 | 12.55 | 10.83 |
| `--text-2` #c2c0b6 | 10.10 | 8.31 | 7.25 | 6.25 |
| `--text-3` #9c9a92 | 6.54 | 5.38 | 4.69 | **4.05 (fails AA)** |
| status texts (info/danger/success/warning) | 7.45–7.78 | 6.13–6.40 | 5.35–5.58 | 4.61–4.81 |
| status text on its own `-surface` | 4.51–4.67 (passes AA by a thin margin) | | | |

The fix that needs no new token is a usage rule: **never put `--text-3` on `--surface-3`** (popovers and menus), and use `--text-2` there instead. Apple's 7:1 aim for small custom-coloured text is met only by `--text-1` and `--text-2` on every surface. Status pills sit just above 4.5:1, so they should carry at least medium weight. The existing status set (info blue, warning amber, danger red, success green) is fine, as long as **red and green never carry meaning alone**. Apple specifically names red/green as a problem pair ([HIG Color](https://developer.apple.com/design/human-interface-guidelines/color)), and colour-blind-safe practice says to pair every status colour with an icon or a word ([EU data viz guide](https://data.europa.eu/apps/data-visualisation-guide/accessible-colour-palettes)).

Glass needs a separate decision. The HIG says "Don't use Liquid Glass in the content layer" and treats translucency as a layer for controls only ([HIG Materials](https://developer.apple.com/design/human-interface-guidelines/materials)). Impeccable refuses "decorative glass/blur", and Liquid Glass doesn't exist natively on Android. `tokens.css` still defines `--panel-blur: 16px` and `--panel-saturate: 180%`. The mobile `ui.tsx` uses translucent "glass" colours and a heading `textShadowRadius: 14`, which is in effect a glow. Both conflict with Manoj's stated taste and with the evidence. Retiring them changes the token layer, so the decision is his.

Apple says to follow the system appearance and to avoid an app-only appearance setting. It allows a dark-only interface only "in rare cases" such as immersive media ([HIG Dark Mode](https://developer.apple.com/design/human-interface-guidelines/dark-mode)). Yggdras being dark-only is therefore a deliberate deviation. It is defensible on owner preference, but it should be recorded as a decision rather than left implicit.

## The reminder call is two layers, and Start/Remove live on the second

Android settles the hardest constraint. A `CallStyle` notification, available from API 31, gets "top priority in the notification shade", but its Answer and Decline actions are drawn by the system, and **"manual labeling of the buttons is not supported"** ([Android Developers, CallStyle](https://developer.android.com/develop/ui/views/notifications/call-style)). The design therefore splits into two layers. **Layer 1** is the system ring. Its caller is a `Person` named after the assistant, marked important. Its text names the event and the time remaining, for example "Standup in 5 min". From API 34 it can be made non-dismissible with `setOngoing(true)`. **Layer 2** is the app's own full-screen surface, opened through the notification's `contentIntent` after Answer. It owns the two decisions, Start and Remove. Decline on Layer 1 should mean "not now" and must never silently delete the task.

The same Android documentation covers caller identity. On iOS, Apple's notification guidance gives communication notifications an avatar instead of the app icon ([HIG Notifications](https://developer.apple.com/design/human-interface-guidelines/notifications)), and CallKit takes a monochrome template icon ([CXProviderConfiguration](https://developer.apple.com/documentation/callkit/cxproviderconfiguration)). Lia should have one consistent monochrome mark used across the ring, the call screen and the chat.

The voice apps that set today's expectations moved away from a full-screen orb in 2025–26. ChatGPT folded voice into the chat thread, with a live transcript, because users in orb mode couldn't re-read what had been said ([TechCrunch, Nov 2025](https://techcrunch.com/2025/11/25/chatgpts-voice-mode-is-no-longer-a-separate-interface/)). Gemini Live's redesign uses a compact pill with mute on one side and sharing on the other, plus a transcript button ([9to5Google, Apr 2026](https://9to5google.com/2026/04/19/gemini-live-app-redesign/)).

Put together, the in-call screen runs top to bottom:

1. Lia's identity and the call timer.
2. An event card with the title, the time remaining and the location or link.
3. The last two or three transcript turns, with older lines dimmed.
4. A one-word status ("Listening", "Thinking", "Speaking") with a quiet amplitude indicator.
5. **Start and Remove as the two large decision buttons.**
6. A bottom control row: mute, speaker, end.

Start is the likely action, so it takes the primary style. The HIG's rule is "use style, not size" to mark the preferred choice, and never give the primary role to a destructive action ([HIG Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons)). So Remove is secondary, not red. It is also undoable from the follow-up notification or chat, which matches Apple's "avoid alerts for common, undoable actions" ([HIG Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts)). The current call screen fails several of these rules. It uses hard-coded green (#6fbf8e) and red (#d9665b) round buttons, the classic red/green pair. It relies on glyphs, and its labels are 12 px muted text. Its "speaking" indicator sits outside the token layer.

The ADHD evidence explains why the call must stay rare and specific rather than become the default channel. A 109-person RCT found SMS reminders **didn't** improve adherence in an ADHD internet intervention, and the authors flagged habituation ([PMC9149073](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9149073/)). A study of 10,372 real-world notifications showed that even useful ones disrupt ([UCL CHI16](https://discovery.ucl.ac.uk/1502364/1/CHI16.pdf)). A field study found people habituate to frequent app notifications until they ignore them ([core.ac.uk](https://core.ac.uk/download/42498717.pdf)). W3C's cognitive-accessibility guidance says the user controls when, how often and in what form reminders arrive ([COGA 4.8.7](https://www.w3.org/TR/coga-usable/)). WCAG 2.2.4 (AAA) lets users postpone or suppress anything that isn't an emergency ([WCAG 2.2](https://www.w3.org/TR/WCAG22/)). Apple adds two rules. Don't send repeat notifications "even if someone hasn't responded". Reserve the time-sensitive level for events "happening now or within an hour" ([HIG Notifications](https://developer.apple.com/design/human-interface-guidelines/notifications); [HIG Managing notifications](https://developer.apple.com/design/human-interface-guidelines/managing-notifications)).

The resulting standard is an escalation ladder. A silent badge handles low-stakes items, a normal notification handles routine ones, and a call is reserved for items marked must-not-miss. A missed call becomes one notification, not repeated rings. The wording names the task and its first physical step with no guilt language. The ladder and the copy are inferences. **No study has tested voice-call reminders, escalation ladders or lead times for ADHD adults**, so the 5-minute lead time is a product choice to measure, not a proven value. The timing-deficit evidence is real: a meta-analysis of 55 studies found timing deficits in ADHD, with a small-to-medium effect on time estimation ([Southampton eprint](https://eprints.soton.ac.uk/456003)). That supports always showing time as "in 5 min" rather than only "09:55".

## Tasks, calendar and chat share one mental model built on undo

The best task apps reduce capture to one line. In Todoist 10, the lower-right "+" opens a single field above the keyboard. Return saves and keeps the field open, and date phrases are highlighted inline and then removed from the title ([MacStories](https://www.macstories.net/reviews/todoist-10-brings-intelligent-input-themes-and-new-gestures/)). Its later "cleaner, simpler Quick Add" shows action chips only after typing starts ([Todoist](https://www.todoist.com/help/todoist/product-updates/a-cleaner-simpler-quick-add-june-29-PuIpiLmLh)). Swipes are directional: right completes and left reschedules, and they are customisable ([Todoist help](https://todoist.com/help/articles/complete-or-uncomplete-a-task)). The HIG requires an on-screen alternative to every gesture ([HIG Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility)). Each row therefore needs a visible checkbox, plus a "More" action that exposes Reschedule.

COGA's "short critical paths", "don't rely on memory" and "make it easy to undo" patterns support the same shape ([COGA](https://www.w3.org/TR/coga-usable/)). So does the CSCW 2026 interview study, in which adults with ADHD asked for tools that "suggest, not decide", flexible plans and no punishment for missed days ([arXiv 2603.17258](https://arxiv.org/html/2603.17258v1)). Missed tasks carry forward quietly. Completion gives a small immediate signal, meaning a check plus an optional haptic. There are no streak losses, leaderboards or variable rewards, given the mixed delay-aversion evidence and the link between ADHD symptoms and problematic reward-driven media use ([UvA 2023](https://pure.uva.nl/ws/files/298304703/ADHD_symptoms_and_problematic_digital_media_use_in_emerging_adults.pdf)). AI task breakdown, as in Goblin Tools and Tiimo, fits if it shows only the first step by default. Tiimo's visual countdown is a vendor claim with no independent trial ([Tiimo](https://www.tiimoapp.com/product/focus)).

Calendar should default to a Day or agenda view with a current-time line and the next item emphasised. Structured's single vertical timeline of events, tasks and routines is the reference ([App Store](https://apps.apple.com/app/structured-daily-planner/id1499198946)). On Android, Google Calendar's 2025 redesign added contained time-slot blocks for legibility and an FAB menu (Event / Task / Birthday) ([9to5Google](https://9to5google.com/2025/08/07/google-calendar-material-3-expressive-redesign/); [Android Authority](https://www.androidauthority.com/google-calendar-expressive-update-3558226)). Event detail opens as a bottom sheet with the **same Start and Remove** actions as the call, so Manoj learns one model. Sheets follow the HIG: one at a time, swipe to dismiss, Cancel paired with Done, and a confirmation only when there are unsaved changes ([HIG Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets)). Events Lia will ring about carry a small call glyph plus text, never colour alone.

Chat has the most mature conventions:

- **Composer.** It is docked at the bottom, grows with the text up to a cap, and offers Stop while a reply streams ([Setproduct](https://www.setproduct.com/blog/ai-chat-interface-ui-design)).
- **Messages.** User messages are right-aligned bubbles. Assistant replies are full-width text in a reading column of about 720–768 px on large screens.
- **Reply states.** Each state has its own look: queued (pulsing dot, no fake progress), thinking (collapsed by default), streaming (caret), complete, error (what happened plus one "Try again") and stopped (partial reply kept).
- **Scrolling.** Auto-scroll happens only within 100 px of the bottom. Otherwise a "Jump to latest" control appears.
- **Message actions.** Per-message actions are always visible on mobile.

Apple's generative-AI guidance adds three rules. Progress text should be specific ("Searching your notes on…", not "Processing…"). People should be told that AI output can be wrong. And output should be easy to retry or revert ([HIG Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)). Voice belongs in the composer, not in a tab, following ChatGPT's waveform icon. Each call transcript should land in the chat afterwards as a thread, so the call and the chat history form one surface. Half-typed drafts must persist and never time out, which satisfies WCAG 2.2.6 by design ([WCAG 2.2](https://www.w3.org/TR/WCAG22/)).

Navigation follows directly. Material puts **three to five top-level destinations in a bottom bar**, and Material 3 Expressive shrank the bar from 80 dp to 64 dp ([pub.dev material_navigation](https://pub.dev/packages/material_navigation); [9to5Google](https://9to5google.com/2025/05/14/material-3-expressive-navigation/)). The HIG adds that tabs navigate and never act, are never disabled or hidden, use one-word labels, and use badges only for critical information ([HIG Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)). A Today · Tasks · Calendar · Chat bar fits both. Voice, history and settings sit outside the tabs. The tab set and the "Lia will call at 9:55" card on Today are proposals for Manoj, not sourced conclusions.

## Conclusion

Most of this standard is subtraction. The cited rules mostly remove things: glass, glow, red/green, extra motion, alerts for undoable actions, repeated reminders and memory demands. Very little of it is new design. That suits a closed token layer. The web tokens already contain nearly every value the evidence asks for, so the real redesign work is **parity and pruning**. Bring the mobile app, now on its own hard-coded "open-air" palette, onto the same tokens. Retire the blur and text-shadow effects. Enforce a handful of usage rules, such as no `--text-3` on `--surface-3`. Very few new values are needed: a 48 dp touch-target size on mobile, a focus-ring width, a chat line height and reading-column width, and a call-button colour mapping.

The honest limit is that the ADHD-specific rules are well-reasoned bets, not proven effects. Pre-registering a few cheap measures before the redesign ships would turn them into evidence, in the spirit of "measure, don't guess". Good candidates are the dismiss-without-action rate on calls, the share of answered calls ending in Start versus Remove, and the time from capture to saved task.

---

## Merged design checklist

**Evidence strength:**

- **S** — standard (W3C, Android or Apple spec).
- **P** — platform guidance (HIG or Material).
- **R** — peer-reviewed research.
- **C** — consensus of 3+ design skills.
- **V** — single app, vendor or practitioner source.
- **I** — inference from the above.
- **M** — measured in this repo.

**Token column:**

- **ok** — existing tokens suffice.
- **usage** — a rule about existing tokens, with no new value.
- **NEW: owner** — needs a new or changed token value, so Manoj decides.
- **parity: owner** — needs the mobile app to adopt the token layer, so Manoj decides.

### Global: type

| # | Item | Evidence | Token |
|---|---|---|---|
| G1 | Body text 16 (`--text-base`); nothing below 12 (`--text-xs`); never below the HIG minimum of 11 | P, C | ok |
| G2 | Weights 400/500/600 for UI; no Thin/Light/300 anywhere (fix the call avatar's 300 weight) | P | ok / parity: owner |
| G3 | All mobile text in sp with font scaling on; every screen tested at 200% scale; inline layouts stack at large sizes | S, P | ok |
| G4 | Hierarchy by weight and colour (`--text-1/2/3`) before size; at most three text levels per screen | C | usage |
| G5 | `tabular-nums` on times, durations, counts and the call timer | C | ok |
| G6 | No tracked all-caps labels, eyebrows, middle-dot meta strings or arrows glued to button text | C | usage |
| G7 | Sentence case; buttons name the action ("Start task", not "OK"); no exclamation marks; errors say how to fix | P, C | usage |
| G8 | Line length about 65–80 characters for reading surfaces (chat, notes) | C, V | NEW: owner (max-width token) |

### Global: spacing and layout

| # | Item | Evidence | Token |
|---|---|---|---|
| G9 | All spacing from the 4 px Tailwind multiplier; no arbitrary values (`lint:tokens` stays green) | C | ok |
| G10 | Tight inside groups, generous between groups; more space above a heading than below | C | usage |
| G11 | Respect safe areas, notch and keyboard insets on every screen | P, C | ok |
| G12 | Concentric radii (inner = outer − padding); controls 8–10, cards 12 (`--radius-xl`); pills only for small controls | C | usage |
| G13 | No cards inside cards; no grids of identical icon + heading + text cards | C | usage |
| G14 | Order content by importance; the one primary action sits at the top or leading edge, or in the thumb zone on mobile | P | usage |

### Global: colour

| # | Item | Evidence | Token |
|---|---|---|---|
| G15 | Text 4.5:1 and controls/focus 3:1 on the actual surface they sit on | S | ok |
| G16 | Never `--text-3` on `--surface-3` (4.05:1, fails); use `--text-2` in popovers and menus | M, S | usage |
| G17 | Aim for 7:1 on small text, which means `--text-1`/`--text-2` for anything under 14 px | P | usage |
| G18 | Neutral chrome; one accent per view; status colours only for status | C | usage |
| G19 | Never red versus green alone; every status has an icon or a word (done, due soon, overdue) | S, P | usage |
| G20 | Status pills use at least medium weight (status-on-surface pairs are 4.51–4.67:1) | M | usage |
| G21 | Depth from surface steps and hairlines, not shadows; one depth strategy per component | C | usage |
| G22 | Mobile adopts the web tokens: remove `ui.tsx`'s separate hex palette and every hard-coded colour in `call-screen.tsx` | C, M | parity: owner |
| G23 | Retire glass in content: `--panel-blur`/`--panel-saturate` and mobile "glass" colours | P, C | NEW: owner (deprecate tokens) |
| G24 | No glow, gradient text, purple gradients or text shadows (remove mobile `headingShadow`) | C, owner taste | parity: owner |
| G25 | Record "dark-only" as a decision, since the HIG prefers following the system | P | NEW: owner (decision record) |

### Global: motion and feedback

| # | Item | Evidence | Token |
|---|---|---|---|
| G26 | Tap feedback within 80–150 ms (`--duration-xshort`/`--duration-short`); nothing instant (0 ms) for state changes | C | ok |
| G27 | Interaction feedback ≤200 ms (`--duration-medium`); only `--ease-practical`; no new curves | C | ok |
| G28 | Animate only transform and opacity; never `transition: all`; animations are interruptible | C | ok |
| G29 | Actions done many times a day (check task, send message) get no decorative animation | C | usage |
| G30 | Reduced motion respected (OS setting): fades replace slides, no depth or blur animation | S, P | ok |
| G31 | No looping motion except for live state (speaking indicator, streaming caret) | C | usage |
| G32 | Haptics sparse, tied to discrete outcomes (complete, Start, Remove), optional in settings | P | NEW: owner (haptic vocabulary) |

### Global: states

| # | Item | Evidence | Token |
|---|---|---|---|
| G33 | Every control has default, pressed, focus, disabled (plus hover on web) states; pressed doesn't change layout bounds | C, P | ok (`--state-*`) |
| G34 | Every data view has loading (skeleton mirroring content), empty (one next action), error (cause plus one recovery) | C, P | usage |
| G35 | Show something immediately; specific progress text; determinate progress when the length is known | P | usage |
| G36 | Undo snackbar instead of confirmation for common, undoable actions; confirm only irreversible ones | P, S | usage |
| G37 | Loading buttons keep their label and show an inline spinner | C, P | usage |
| G38 | No auto-dismiss timers for anything important; drafts never time out | P, S | usage |

### Global: accessibility

| # | Item | Evidence | Token |
|---|---|---|---|
| G39 | Touch targets ≥48 dp on mobile and ≥44 px on touch web; current 44/46 px mobile buttons raised to 48 | S, P, M | NEW: owner (mobile size token) |
| G40 | Web `--row-h` (28 px) is fine for pointer use but needs a ≥44 px touch variant | S, M | NEW: owner |
| G41 | Visible focus ring at 3:1 (`--ring`); 2 px perimeter for AAA focus appearance | S | NEW: owner (ring width; only 0.5 px border exists) |
| G42 | Focus never hidden behind sheets or sticky bars | S | usage |
| G43 | TalkBack labels state purpose, not looks; unique per row (include the task name); decorative icons hidden | S | usage |
| G44 | Every gesture has an on-screen alternative (swipe → checkbox and menu) | P | usage |
| G45 | One icon family, one stroke weight; no emoji or Unicode glyphs as icons (the call screen uses text glyphs) | C | usage |
| G46 | Reminders controllable for time, frequency and channel; non-emergency interruptions can be postponed | S | usage |

### Calls

| # | Item | Evidence | Token |
|---|---|---|---|
| C1 | Layer 1 is a system CallStyle ring with system Answer/Decline; don't try to relabel them | S | ok |
| C2 | Caller is a `Person` "Lia" with one monochrome mark; text = event plus time remaining ("Standup in 5 min") | S, P | ok |
| C3 | Decline means "not now": it never deletes and leaves one follow-up notification with Start/Snooze | P, I | usage |
| C4 | Layer 2 order: identity and timer → event card → last 2–3 transcript turns → status word → Start / Remove → mute · speaker · end | V, I | usage |
| C5 | Start is the primary style; Remove is secondary (not red) and undoable afterwards | P | usage |
| C6 | Replace the hard-coded green/red round buttons with token roles plus text labels at ≥14 px | P, S, M | parity: owner (call colour mapping) |
| C7 | Decision buttons ≥48 dp tall, with ≥12 dp gaps between them and from the end-call control | S, P | NEW: owner (mobile size token) |
| C8 | One-word status ("Listening", "Thinking", "Speaking") in a polite live region; quiet amplitude indicator, no glow | V, S | usage |
| C9 | Calls reserved for must-not-miss items; lower tiers use badges or notifications | R, I | usage |
| C10 | A missed call becomes a single notification; no re-ringing | P | usage |
| C11 | No guilt wording; name the first physical step | V, I | usage |
| C12 | Respect Do Not Disturb; lead time and call opt-in set per item or category | S | usage |
| C13 | Transcript saved into chat as a thread after the call | V | usage |
| C14 | Track the dismiss-without-action rate and the Start-vs-Remove share as pre-registered measures | I | usage |

### Tasks

| # | Item | Evidence | Token |
|---|---|---|---|
| T1 | Lower-right add button opens a one-line field above the keyboard; Return saves and stays open | V | usage |
| T2 | Dates parsed inline and highlighted; chips appear only after typing starts | V | usage |
| T3 | Row: checkbox, title, one metadata line (time remaining, project); full row ≥48 dp | V, S | NEW: owner (touch row) |
| T4 | Swipe right completes, swipe left reschedules; both also available on screen | V, P | usage |
| T5 | Completion: check plus optional haptic plus undo snackbar; no confetti, streaks or leaderboards | R, C | usage |
| T6 | Overdue items carry forward quietly; overdue shown by icon and text, not red alone | S, V | usage |
| T7 | Default view shows one next action, with the full list one tap away | S, I | usage |
| T8 | AI breakdown shows the first step only, with the rest expandable | V, I | usage |
| T9 | Delete uses undo, not a dialog | P | usage |
| T10 | Lists over 50 items virtualised (FlashList) | C | usage |

### Calendar

| # | Item | Evidence | Token |
|---|---|---|---|
| K1 | Default view is Day/agenda with a current-time line and the next item emphasised | V, I | usage |
| K2 | Tasks and events on one timeline; untimed tasks in a section | V | usage |
| K3 | Event block: title then time range; times in `tabular-nums` and locale format | C | ok |
| K4 | Events Lia will call about carry a call icon plus text | S, I | usage |
| K5 | Event detail in a bottom sheet with the same Start / Remove as the call | P, I | usage |
| K6 | One sheet at a time; swipe to dismiss; Cancel paired with Done; confirm only on unsaved changes | P | usage |
| K7 | Time shown as remaining ("in 25 min") as well as clock time | R, I | usage |
| K8 | Event colours come only from existing status/info hues; no per-calendar palette | C | usage (a palette would be NEW: owner) |

### Chat

| # | Item | Evidence | Token |
|---|---|---|---|
| H1 | Composer docked at the bottom, growing to a cap; Stop while streaming; voice button in the send slot when empty | V | usage |
| H2 | User messages as right bubbles; Lia full-width text; reading column about 720–768 px on wide screens | V | NEW: owner (max-width) |
| H3 | Body line height about 1.6 for Lia's replies | V | NEW: owner (line-height) |
| H4 | Separate visuals for queued, thinking (collapsed), streaming, complete, error (plus "Try again") and stopped (partial reply kept) | V, P | usage |
| H5 | Specific progress text ("Searching your notes on…") | P | usage |
| H6 | Say once, plainly, that answers can be wrong; easy retry and revert | P | usage |
| H7 | Auto-scroll only near the bottom; otherwise "Jump to latest" | V | usage |
| H8 | Per-message actions always visible on mobile; copy shows a brief check | V | usage |
| H9 | Empty state: input first plus 2–3 suggestions | V | usage |
| H10 | Drafts persist across app switches and restarts | S | usage |

### Navigation

| # | Item | Evidence | Token |
|---|---|---|---|
| N1 | Bottom bar with 3–5 destinations; proposed Today · Tasks · Calendar · Chat (owner decides) | P, I | usage |
| N2 | Tabs navigate only; never disabled or hidden; one-word labels | P | usage |
| N3 | Badges only for critical items (for example a missed must-not-miss call) | P | usage |
| N4 | Voice isn't a tab; history and settings in a drawer or behind an avatar | V, I | usage |
| N5 | Titles under 15 characters; app name isn't a title | P | usage |
| N6 | System back behaves per Android (the host convention wins); dialog positive action on the right | P | usage |
| N7 | Relaunch restores the last screen; no splash text | P | usage |
| N8 | Web URL reflects the tab and filters | C | usage |
