# Agent reach: Composio, a browser and a terminal

Date: 2026-12-06. Owner: Manoj. Status: **proposed, waiting for approval**.
Decision record: `rationale/decisions/20261206-agent-reach.md`.

## Why

Yggdras should not be the reason something can't be done: booking a tennis court or a
restaurant, finding an event, running a quick calculation on a file. The Composio talk
(2026-12-05) names the three ways an agent reaches the world. Yggdras has none of them yet:

| Kind | For | Runs on (Manoj, 2026-12-06) |
|---|---|---|
| **App APIs**, through Composio | apps with an API (Google, Slack, ticketing, some booking platforms) | the hosted backend (Railway) |
| **Browser** | sites with no API: most local courts and restaurants | **the laptop** (Playwright) |
| **Terminal** | code, files, data, conversions | **the laptop** (Docker) |

## What exists and stays

- The router (quick / single / multi) decides whether tools are needed at all. Quick replies
  use no tools.
- The host runs the tool loop; the tool gate owns the domains and schemas; a risky tool
  becomes an approval card; the Activity page shows runs and cost.
- 21 vendor MCP connectors. A connector tool's risk comes from its MCP annotations, and an
  unknown tool counts as risky.

The three new kinds plug into these same pieces as three new tool domains: `apps`, `web`,
`sandbox`. No second agent framework.

## Approval policy (Manoj: "reads + low-risk writes")

One deterministic table in code (`reach_policy.py`), the same for all three kinds, reviewed
in the PR. No model decides it.

| Class | Examples | What happens |
|---|---|---|
| read | search, list, get, availability, open a page, read a page, run code with no upload | runs; recorded in Activity |
| low-risk write | create a draft, add a calendar hold, add a task in a connected to-do app | runs; recorded with Undo where the app allows it |
| write | send, post, book, reserve, buy, update, submit a form, upload from the sandbox | **approval card** with the exact app, action and fields (for the browser, a screenshot of the filled form) |
| blocked | delete, remove, transfer, change account, security or admin settings | refused |
| unknown | anything the table doesn't match | **card** |

Hard limits that no approval lifts:
- No passwords, payment details or ID numbers are ever typed. A step that needs one is handed
  to Manoj with the page left open.
- CAPTCHAs are never solved; they are handed to Manoj.
- Brain notes never go to Composio or a website. Only the fields shown on a card leave.

## Architecture

```
phone / web ──► hosted API ──► router ──► host ──► tool gate
                                                 ├─ apps    → Composio SDK (hosted)
                                                 ├─ web     ┐ job queue (Postgres)
                                                 └─ sandbox ┘   ▲ outbound long-poll
                                                                laptop worker
                                                                ├─ Playwright, own profile
                                                                └─ Docker, one container per job
```

- **Laptop worker** (new, `yggdress_app.laptop_worker`). Started with the local runtime.
  Connects *outbound* over HTTPS with a device token, so no port is opened on the laptop. It
  claims jobs, runs them and posts back the results and screenshots.
  - When the laptop is off, the tool answers "your laptop is offline; I'll do it when it's
    back". The job waits (bounded, 24 h) and a push arrives when it finishes. The phone shows
    whether the laptop is online.
- **Browser job.** A small browser agent runs *on the laptop*: the model plus
  navigate/read/click/type/screenshot on an accessibility snapshot. It uses a dedicated
  Chromium profile, never Manoj's Chrome. Manoj signs in to booking sites in that profile
  himself, once.
  - It stops before any write-class click (book, reserve, pay, submit) and returns a card
    with the screenshot. On approval, a resume job makes that one click.
- **Sandbox job.**
  - Runs as `docker run --rm` with 1 CPU, 1 GB of memory and a time limit, as a non-root
    user with a read-only image plus a scratch folder.
  - No host folders are mounted and no environment secrets are passed. The network is on.
  - Files go in and out only through the job.
- **Composio** (hosted).
  - Two tools: `apps_search(query)`, which wraps COMPOSIO_SEARCH_TOOLS, and
    `apps_execute(tool, arguments)`.
  - Every execute goes through the policy table first.
  - Apps are connected from the Connectors page with Composio's sign-in link.
- **Triggers.**
  - A Composio webhook reaches `POST /v1/apps/triggers`, which verifies the signature and
    records an agent run with a new `trigger_event` source.
  - Such a run may only notify Manoj or propose cards; it never acts.

Temporal stays off until the memory upgrade. The job queue is a plain table, so moving these
jobs onto Temporal workflows later changes only the dispatcher.

## Phases (one PR each; each ends with tests passing and a screenshot check on the phone)

1. **Decision record and policy table.** `reach_policy.py`, with a test for every class and
   for the unknown case.
2. **Composio apps.** The `apps` domain, search and execute, cards, Connectors-page sign-in,
   Activity rows. Tests use a fake Composio client (free). Live check: one read and one
   carded write, once Manoj's key is set.
3. **Laptop worker and job queue.** An expand-only migration adds `app.device_jobs`. A
   device token, the online status, and offline queueing with a push on completion.
4. **Browser.** Playwright on the laptop worker, the dedicated profile, stop-before-write
   cards, screenshots on the phone. Tests run against a local test page.
5. **Terminal.** Docker sandbox jobs with limits. Tests cover limits, no mounts and no
   secrets.
6. **Triggers.** The webhook, signature check, `trigger_event` source and notify-only runs.
7. **End to end on the phone, with screenshots:**
   - "Find tennis courts free on Saturday near me";
   - "Book the 10:00 one", which must arrive as a card;
   - "What events are on in my city this weekend";
   - "Convert this CSV to a chart".

## What Manoj provides (never pasted in chat)

- A Composio account. `COMPOSIO_API_KEY` goes in `.env` and in Railway (by name only).
- Docker Desktop running on the laptop.
- One sign-in per booking site, in the agent's browser profile.

## Costs

- Composio's free tier covers this use.
- The browser and sandbox are free; they run on the laptop.
- Model calls are the main cost: each browser step is one call. Every run carries a step
  budget and a cost cap, shown in Activity.

## Not in scope

- Browser or sandbox hosting in the cloud.
- iMessage or WhatsApp channels.
- Temporal.
- App size (on hold).
