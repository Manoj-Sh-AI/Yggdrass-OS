# Agent reach: Composio for APIs, a laptop browser, a laptop terminal

Date: 2026-12-06. Owner choices (Manoj, in chat):
- Composio, gated: apps with an API through Composio's search and execute tools.
- Browser: local on the laptop (Playwright), not a cloud browser.
- Terminal: Docker on the laptop, not a cloud sandbox.
- Approvals: reads and low-risk writes run; every other write is a card; deletes are blocked.
- Build now against fakes; Manoj creates the accounts and keys.

**Why.** Booking, event search and ad-hoc computation were out of reach: Yggdras had no
general API layer, no browser and no terminal. These are the three tool kinds the Composio
talk describes (2026-12-05).

**Privacy.** This amends "private by default" in one bounded way. Composio holds the OAuth
tokens for the apps connected through it and sees the arguments of each call. The brain
stays local, and no note text is sent unless it is a field shown on a card Manoj approved.
Keeping the browser and the terminal on the laptop means visited pages and executed code
never pass through a third-party host.

**Trade-off accepted.** The browser and the terminal work only while the laptop is on. Jobs
wait up to 24 h and notify on completion. A cloud browser or sandbox can replace the laptop
worker later without changing the tool domains.

**Rules no approval lifts.** No passwords, payment details or ID numbers are typed; CAPTCHAs
are handed to Manoj; deletes are blocked.

Plan: `planning/agent-reach-plan.md`.
