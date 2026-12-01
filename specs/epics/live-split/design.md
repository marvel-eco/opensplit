# Open Split — Design

## 1. Data model: `status` + `draft_state_json` on `split_expenses`

Migration `350_opensplit_open_splits` extends `split_expenses` with four columns:

```sql
ALTER TABLE split_expenses
  ADD COLUMN status TEXT NOT NULL DEFAULT 'finalized'
  CHECK (status IN ('open', 'finalized'));
ALTER TABLE split_expenses ADD COLUMN draft_state_json TEXT;
ALTER TABLE split_expenses ADD COLUMN finalized_at TEXT;
ALTER TABLE split_expenses ADD COLUMN finalized_by TEXT;

CREATE INDEX IF NOT EXISTS idx_split_expenses_group_status
  ON split_expenses (org_id, group_id, status, expense_date DESC);
```

- Existing rows default to `status = 'finalized'`, preserving 100% backwards compatibility with zero data backfill.
- When an expense is saved with `status = 'open'`, `draft_state_json` stores the serialized `SplitDraftState` (capped at 64 KB) and `split_expense_shares` stores the best-effort current per-person `owed_cents` (allowing partial/unassigned totals while `open`).
- When an expense is finalized (`status = 'finalized'`), strict integer-cent sum validation runs (total shares must equal `amount_cents`, all items assigned), `finalized_at` and `finalized_by` are stamped, and `draft_state_json` is cleared (`NULL`).

### Rejected alternative: separate `split_live_splits` + `split_live_items` tables

Creating parallel tables for live splits and converting them into `split_expenses` on finalization would duplicate:
- receipt attachment (`split_bills.expense_id`),
- event tagging (`split_expenses.event_id`),
- comments and expense history (`split_comments`, `split_expense_history`),
- all five split methods (`equal`, `exact`, `percentage`, `shares`, `itemized`), and
- `AddExpenseSheet` / `ItemizedEditor` UI flows.

A single `status` column plus `draft_state_json` on `split_expenses` lets **any** expense in SplitEco become an Open split with zero duplication.

## 2. Balance exclusion

Every ledger aggregation in `apps/projects-worker/src/splits/router.ts` (group balances, simplified debts, friend balances, home overview, and Settle-up suggestions) adds:

```sql
AND status = 'finalized'
```

Open splits appear in the group expense feed and event feed so members can see and tap them, but they **never** alter `"You owe ₹X overall"` or per-friend balances until finalized.

## 3. Preserving all split options until finalized

While `status = 'open'`, `draft_state_json` stores:

```ts
export interface SplitDraftState {
  uiMethod: "equal" | "exact" | "percentage" | "shares" | "adjust" | "items";
  selectedIds: string[];
  exactMap: Record<string, string>;
  pctMap: Record<string, string>;
  sharesMap: Record<string, string>;
  adjMap: Record<string, string>;
  billItems: BillItem[];
  billAdjs: BillAdjustment[];
}
```

Switching from `Items` to `Equal` and saving as an Open split **does not discard** `billItems` or `billAdjs`. Any group member who opens the split later can switch freely across all six UI modes and see every previously entered item card, adjustment, and share until someone finalizes the split.

## 4. Add / Edit Expense header (`AddExpenseSheet`)

The center form of `AddExpenseSheet` remains unchanged. The header adds one action button beside the finish tick:

- **`✕`** (`ROUND_BTN`, `bg-[var(--sw-bg-3)]`): cancel/discard.
- **`Save`** (`ROUND_BTN`, `bg-[var(--sw-bg-3)]`, static `Save` icon, green tint when already open): saves the expense with `status: "open"` and `draftState`, relaxing 100%-assigned validation so unfinished splits can be saved and claimed collaboratively. Hidden for personal (solo) expenses.
- **`✓`** (`ROUND_BTN` + `bg-[var(--sw-teal)] text-white`): validates full allocation and saves with `status: "finalized"`, immediately updating group balances.

## 5. Group screen & calm Soft-slate tag

- **Header pill:** `● Open split (N)` sits between `Settle up` and `🎉 Events` in `opensplit-app.tsx`. Tapping it toggles a filter showing only open splits in the group.
- **Inline feed rows:** Open splits render in chronological order with:
  - **Soft-slate `Open` tag:** `rounded-[5px]`, hairline `border-[var(--sw-line-strong)]`, `bg-[var(--sw-bg-2)]`, `text-[var(--sw-fg-2)]`, and a tiny `1.5×1.5` teal dot using a calm `3.6s` opacity fade (`1 → 0.35 → 1`, no pop-out ring or scaling).
  - **Subtitle:** `<Payer> paid ₹X • unfinished`.
  - **Right side:** `your share ₹Y` (if the current user's `owedCents > 0`) or `tap to claim` on a softly highlighted `bg-[var(--sw-bg-2)]` row (if `owedCents === 0`).

## 6. Realtime sync & nudges

- `POST/PATCH /expenses` already emits `expense.created` / `expense.updated` to `RealtimeHub`; `opensplit-app.tsx` invalidates group expense queries on receipt so open counts, `your share`, and `tap to claim` states update live within ~1s.
- Creating an Open split or tapping **Nudge** enqueues a notification via `notifications-worker` / `web-push` to group members with `owedCents === 0`, deep-linking directly into the expense.
