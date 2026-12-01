# Open Split — Implementation Plan

Sequencing: `LS-1` → `LS-2` → `LS-3` → `LS-4`. Each milestone is one task and one pull request.

## LS0 — the spec (`LS-1`)
**Goal:** Adopt the Open Split design of record and task contracts on `main`.
**Done when:**
- `specs/epics/live-split/` contains `README.md`, `design.md`, `implementation-plan.md`, `risks-and-open-questions.md`, and `IMPLEMENTATION-STATUS.md`.
- `tasks/LS-1.TaskContract.yaml` through `tasks/LS-4.TaskContract.yaml` exist and are attached in Orunbase.

## LS1 — Schema, contracts, balance exclusion & API (`LS-2`)
**Depends on:** `LS-1`
**Goal:** Persist Open splits and their full `draft_state_json` in D1 while excluding `status = 'open'` expenses from all balance calculations.
**Done when:**
- D1 migration `350_opensplit_open_splits` adds `status`, `draft_state_json`, `finalized_at`, and `finalized_by` to `split_expenses`, is registered in the migrations manifest, and passes `packages/db` tests.
- `@saas/contracts/splits` and `@saas/sdk` expose `SplitExpenseStatus` (`"open" | "finalized"`), `SplitDraftState`, `status`, `draftState`, `finalizedAt`, and `finalizedBy` on expense types and create/update payloads.
- `projects-worker` accepts `status: "open"` + `draftState` (allowing partial/unassigned shares while open) and validates full allocation when `status: "finalized"` (clearing `draft_state_json` and stamping `finalized_at`/`finalized_by`).
- All balance, simplified-debt, friend-net, and Settle-up queries in `projects-worker` filter `AND status = 'finalized'`, covered by unit/integration tests.

## LS2 — Group feed Open split UI & draft-preserving `AddExpenseSheet` (`LS-3`)
**Depends on:** `LS-2`
**Goal:** Ship the Open Split experience in `web-console-next`.
**Done when:**
- Group header renders `● Open split (N)` between `Settle up` and `Events`, toggling an Open-splits-only filter.
- Group feed renders `status === "open"` expenses with the calm Soft-slate `Open` tag, `<Payer> paid ₹X • unfinished`, and `your share ₹Y` or highlighted `tap to claim`.
- `AddExpenseSheet` header has the static `Save` (`ROUND_BTN`) button next to the teal `✓` button, and preserves full `SplitDraftState` (including `ItemizedEditor` items/adjustments) across saves and split-mode switches until finalized.
- `ExpenseDetailInline` displays the Soft-slate `Open` badge, an *"Unfinished · not counted in overall balance"* notice, and quick Edit / Finalize actions.

## LS3 — RealtimeHub sync & push nudges (`LS-4`)
**Depends on:** `LS-3`
**Goal:** Keep Open splits live across group members' screens and notify unclaimed members.
**Done when:**
- Open-split creates, draft saves, and finalizations broadcast over `RealtimeHub` so open group feeds update `Open split (N)`, `your share`, and `tap to claim` within 1s without reload.
- Creating an Open split or tapping **Nudge** sends a push/in-app notification to unclaimed group members that deep-links to the open split.
