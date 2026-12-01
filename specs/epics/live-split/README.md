# Open Split (`live-split`)

**Any SplitEco group expense can be saved as an *Open split* — unfinished, editable live by the group across all split modes (including itemized receipt cards), and excluded from "You owe overall" balances until someone taps `✓` to finalize it.**

## Status

| | |
|---|---|
| Epic | `EP-5` (`live-split`, `epc_K6W4GPWA`) |
| State | Planning: spec under review |
| Key | `LS` (`LS-1` .. `LS-4`) |
| Workspace | `ws_CHJ34A13` (`opensplit`) |

## Read in this order

1. [design.md](design.md) — data model (`split_expenses.status` + `draft_state_json`), UI decisions, and rejected alternatives
2. [implementation-plan.md](implementation-plan.md) — milestone ladder (`LS0`..`LS3`) and observable done-when criteria
3. [risks-and-open-questions.md](risks-and-open-questions.md) — concurrency, balance integrity, and open questions
4. [IMPLEMENTATION-STATUS.md](IMPLEMENTATION-STATUS.md) — as-built milestone status and any departures

## Milestones at a glance

| # | Task | Milestone | What is true when it lands |
|---|---|---|---|
| LS0 | `LS-1` | Spec | This doc set and `tasks/LS-1..LS-4.TaskContract.yaml` are on `main` |
| LS1 | `LS-2` | Schema, contracts & API | `split_expenses` supports `status = 'open' | 'finalized'` and `draft_state_json`; all balance queries exclude `open` expenses |
| LS2 | `LS-3` | Group feed & Open Split UI | `● Open split (N)` pill next to `Settle up`, calm Soft-slate `Open` tag, static `Save` + teal `✓` in `AddExpenseSheet`, and full split-options preservation |
| LS3 | `LS-4` | Realtime sync & push nudges | `RealtimeHub` syncs open-split edits live across devices; creating or nudging an open split notifies unclaimed group members |

## Decided

- **Single table, single status flag:** Open splits live in `split_expenses` (`status = 'open' | 'finalized'`), not a separate `split_live_*` table (design §1).
- **Excluded from overall balances until finalized:** Every balance, simplified-debt, friend-net, and Settle-up query filters `AND status = 'finalized'` (design §2).
- **Full split-options preservation:** `draft_state_json` preserves `uiMethod`, `selectedIds`, `exactMap`, `pctMap`, `sharesMap`, `adjMap`, `billItems`, and `billAdjs` across saves and group members until finalized — even when switching between Equal and Items (design §3).
- **Header action pair:** In `AddExpenseSheet`, a static neutral `Save` (`ROUND_BTN`) button sits beside a teal `✓` (`ROUND_BTN` + `bg-[var(--sw-teal)] text-white`). `Save` saves as an Open split; `✓` finishes & finalizes (design §4).
- **Calm Soft-slate tag:** The `Open` row badge uses a flat `5px` `--sw-bg-2` chip with hairline `--sw-line-strong` border and a slow (`3.6s`) opacity-breathing teal dot — no pop-out rings or scaling (design §5).
