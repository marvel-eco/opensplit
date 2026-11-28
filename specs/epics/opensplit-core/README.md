# Epic: opensplit-core (OS)

**Splitwise's free tier now gates daily expenses and core debt management behind a paywall, while open-source alternatives either lack mobile polish or require self-hosting infrastructure. This epic ships OpenSplit — an open-source, multi-tenant Splitwise replica on Cloudflare Workers and D1 — pairing an integer-cent double-entry expense ledger and min-cash-flow debt simplifier with a native-feeling, installable mobile + web PWA that reproduces Splitwise's UI, bottom-tab navigation, and spring animations.**

Friends, roommates, and travel groups sign in, create groups or add friends, log shared expenses in any split mode (equal, exact, percentage, shares, or itemized), inspect simplified net balances, and settle up in one tap from their phone home screen or desktop browser — with zero daily limits and full data export.

## Status

| Field | Value |
|-------|-------|
| Status | In progress |
| Cluster | **OS** (OS0–OS3) |
| Owner(s) | `packages/db` (schema) · `apps/projects-worker` + `apps/notifications-worker` + `apps/api-edge` (ledger & API) · `packages/contracts` + `packages/sdk` (the wire) · `apps/web-console-next` (mobile + web PWA) |
| Builds on | `cirrus baseline-v1` — reuses `identity-worker`, `membership-worker`, `projects-worker`, `notifications-worker`, `events-worker`, `api-edge`, and `web-console-next` |
| Changes | Adds D1 ledger tables, integer-cent split & debt-simplification routes inside `projects-worker`, and replaces the console workspace view with the OpenSplit mobile + web PWA; leaves auth, billing, config, webhooks, and CI untouched |
| Decisions locked | (1) All monetary values stored as integer minor units (`amount_cents`) + ISO-4217 currency code to eliminate float drift. (2) Ledger routes live inside `projects-worker` rather than a new 13th Worker to reuse existing D1 wiring and CI lanes. (3) Mobile experience ships as an installable mobile-first PWA in `apps/web-console-next` with Framer Motion spring physics and touch gestures, keeping a single Cloudflare Workers deployable. |
| Gate | OS1 is invisible (schema + API + debt engine). OS2 is the first user-visible Splitwise mobile + web surface. |
| Shipped as | |

## Read order

1. `design.md` — the resource model, integer-cent split math, API routes, PWA screens/animations, and rejected alternatives
2. `implementation-plan.md` — the milestones and what "done" means for each
3. `risks-and-open-questions.md` — what could go wrong and what was decided
4. `IMPLEMENTATION-STATUS.md` — what actually shipped (kept distinct from intent)

## Milestones at a glance

| Milestone | What it lands | Done when |
|---|---|---|
| OS0 — the spec | this doc set and `OS-1` contract | merged to `main` and attached to the epic |
| OS1 — Expense ledger, splits & debt simplification API | D1 migration, shared contracts, integer-cent split engine, greedy min-cash-flow simplifier, and CRUD/settle/comment routes in `projects-worker` + `api-edge` | migrations applied on stage & prod; unit/contract tests pass; live API creates groups, splits expenses in all 5 modes, simplifies debts, and records settlements |
| OS2 — Native-feeling mobile & web Splitwise UI | Installable PWA manifest, mobile bottom-tab shell + desktop rail, Splitwise-faithful visual theme, Framer Motion spring transitions, bottom-sheet Add Expense flow, swipe actions, Settle Up, and Activity feed | PWA installs on iOS/Android & desktop; user creates a group, adds expenses across all split modes, views live simplified balances, settles up, and posts comments with animations |
| OS3 — Invites, recurring expenses, reminders & export | Shareable group/friend invite links, Cloudflare cron recurring expenses, settle-up reminders via `notifications-worker`, and CSV/JSON ledger export | a second user joins via invite link, recurring expenses materialize on schedule, reminders appear in Activity, and CSV/JSON export downloads valid ledger data |
