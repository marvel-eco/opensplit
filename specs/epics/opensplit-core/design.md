# opensplit-core — design

## 1. The resource

OpenSplit reuses `cirrus`'s `identity-worker` (users, sessions, OAuth), `membership-worker` (organizations/households and roles), `events-worker` (audit stream), and `notifications-worker` (reminders). New domain tables live in a numbered D1 migration under `packages/db/src/migrations/` and are owned by `apps/projects-worker`.

All money is stored as signed 64-bit integer minor units (`amount_cents`, e.g., `1250` for `$12.50`) paired with an ISO-4217 currency code (`USD`, `INR`, `EUR`, etc.). Floating-point arithmetic is forbidden on the server and in balance aggregation.

```
split_groups
  id                  text        grp_… , primary key
  org_id              text        owning workspace / household
  name                text        e.g. "Goa Trip 2026"
  type                text        home | trip | couple | other
  icon                text        category icon key
  default_currency    text        ISO-4217 (default "USD")
  simplify_debts      integer     0 | 1 (default 1)
  invite_code         text        unique shareable token
  created_by          text        usr_…
  archived_at         text        nullable ISO-8601
  created_at          text        ISO-8601

split_group_members
  id                  text        gmb_… , primary key
  group_id            text        FK -> split_groups.id
  user_id             text        usr_… (nullable until invite claimed)
  display_name        text        fallback name for pending members
  email               text        nullable
  role                text        admin | member
  joined_at           text        ISO-8601

split_expenses
  id                  text        exp_… , primary key
  org_id              text        owning workspace
  group_id            text        nullable FK -> split_groups.id (null = 1:1 friend expense)
  description         text        e.g. "Dinner at Fisherman's Wharf"
  category            text        food | transport | lodging | utilities | entertainment | groceries | general
  currency            text        ISO-4217
  amount_cents        integer     > 0
  split_method        text        equal | exact | percentage | shares | itemized
  paid_by_user_id     text        usr_… (primary payer; multi-payer uses split_expense_payers)
  expense_date        text        YYYY-MM-DD
  notes               text        nullable
  receipt_url         text        nullable
  recurring_rule_id   text        nullable FK -> split_recurring_rules.id
  created_by          text        usr_…
  deleted_at          text        nullable (soft delete for undo & audit)
  created_at          text        ISO-8601
  updated_at          text        ISO-8601

split_expense_payers
  id                  text        epr_… , primary key
  expense_id          text        FK -> split_expenses.id
  user_id             text        usr_…
  paid_cents          integer     >= 0 (sum across payers == expense.amount_cents)

split_expense_shares
  id                  text        esh_… , primary key
  expense_id          text        FK -> split_expenses.id
  user_id             text        usr_…
  owed_cents          integer     >= 0 (sum across shares == expense.amount_cents)
  share_input         text        raw input (percentage bps, share weight, or itemized JSON)

split_settlements
  id                  text        stl_… , primary key
  org_id              text        owning workspace
  group_id            text        nullable FK -> split_groups.id
  from_user_id        text        usr_… (payer settling debt)
  to_user_id          text        usr_… (recipient)
  currency            text        ISO-4217
  amount_cents        integer     > 0
  payment_method      text        cash | upi | venmo | bank | other
  note                text        nullable
  settled_at          text        ISO-8601
  created_by          text        usr_…

split_comments
  id                  text        cmt_… , primary key
  expense_id          text        FK -> split_expenses.id
  author_user_id      text        usr_…
  body                text        max 1000 chars
  created_at          text        ISO-8601

split_recurring_rules
  id                  text        rec_… , primary key
  org_id              text        owning workspace
  group_id            text        nullable FK -> split_groups.id
  template_json       text        serialized expense + payers + shares
  cadence             text        weekly | biweekly | monthly | yearly
  next_run_date       text        YYYY-MM-DD
  active              integer     0 | 1
  created_by          text        usr_…
  created_at          text        ISO-8601
```

### Split math & debt simplification invariants

1. **Exact conservation of cents**: For every expense, `sum(paid_cents) === amount_cents` and `sum(owed_cents) === amount_cents`. Remainder cents from equal/percentage/share division are deterministically distributed (`+1` cent to the first `R` participants ordered by `user_id`), guaranteeing zero penny loss.
2. **Per-currency balance isolation**: Balances are computed independently per ISO-4217 currency so multi-currency groups never mix INR, USD, and EUR without explicit conversion.
3. **Greedy min-cash-flow simplification**: When `simplify_debts = 1`, each member's net balance `net = total_paid - total_owed + settlements_sent - settlements_received` is computed per currency. Creditors (`net > 0`) and debtors (`net < 0`) are matched greedily from largest magnitude down, reducing up to `N(N-1)/2` edges to at most `N-1` transfers.

## 2. The API

All routes sit behind `apps/api-edge` under `/v1/organizations/{org}/splits/...`, authenticated by session cookie or bearer token, authorized by org membership, and returning the baseline's `{ data, meta }` envelope (errors as `{ error: { code, message, details } }`).

### Groups & Invites (`apps/projects-worker`)
```
POST   /v1/organizations/{org}/splits/groups
GET    /v1/organizations/{org}/splits/groups
GET    /v1/organizations/{org}/splits/groups/{groupId}
PATCH  /v1/organizations/{org}/splits/groups/{groupId}
DELETE /v1/organizations/{org}/splits/groups/{groupId}
POST   /v1/organizations/{org}/splits/groups/{groupId}/members
POST   /v1/organizations/{org}/splits/invites/{inviteCode}/join
```

### Expenses & Comments (`apps/projects-worker`)
```
POST   /v1/organizations/{org}/splits/expenses
GET    /v1/organizations/{org}/splits/expenses          (?groupId=&friendId=&cursor=&limit=)
GET    /v1/organizations/{org}/splits/expenses/{id}
PATCH  /v1/organizations/{org}/splits/expenses/{id}
DELETE /v1/organizations/{org}/splits/expenses/{id}     (soft delete; supports ?restore=1)
POST   /v1/organizations/{org}/splits/expenses/{id}/comments
GET    /v1/organizations/{org}/splits/expenses/{id}/comments
```

### Balances, Simplification & Settlements (`apps/projects-worker`)
```
GET    /v1/organizations/{org}/splits/balances          (overall net, per-friend, per-group)
GET    /v1/organizations/{org}/splits/groups/{groupId}/balances
POST   /v1/organizations/{org}/splits/settlements
GET    /v1/organizations/{org}/splits/settlements       (?groupId=)
DELETE /v1/organizations/{org}/splits/settlements/{id}
```

### Activity, Recurring & Export (`apps/projects-worker`)
```
GET    /v1/organizations/{org}/splits/activity          (unified timeline: expenses, edits, settlements, comments)
POST   /v1/organizations/{org}/splits/recurring
GET    /v1/organizations/{org}/splits/recurring
PATCH  /v1/organizations/{org}/splits/recurring/{id}
POST   /v1/organizations/{org}/splits/reminders         (dispatches via notifications-worker)
GET    /v1/organizations/{org}/splits/export            (?format=csv|json&groupId=)
```

## 3. The console (Mobile-first + Desktop PWA)

`apps/web-console-next` delivers the full OpenSplit experience with Splitwise-faithful design tokens (`#1CC29F` mint/teal primary, `#FF652F` coral/orange for "you owe", `#5BC5A7` emerald for "you are owed", crisp light/dark surfaces, tabular numerals for all currency amounts) and `framer-motion` spring animations (`stiffness: 380, damping: 32`).

- **Installable PWA shell**: `manifest.webmanifest`, Apple touch icons, `viewport-fit=cover`, safe-area padding (`env(safe-area-inset-bottom)`), and responsive layout:
  - **Mobile (`< 768px`)**: Fixed 5-slot bottom navigation bar — **Groups**, **Friends**, elevated center **`+` Add Expense FAB**, **Activity**, **Account** — with shared-element `layoutId` active tab indicator and swipe-back gestures.
  - **Desktop (`>= 768px`)**: Splitwise 3-column layout (left navigation sidebar with Groups & Friends lists, center feed/detail pane, right summary/balances rail).
- **Groups & Group Detail screen**: Cover header with group type badge, animated overall balance banner, horizontal pill action bar (**Settle up**, **Balances**, **Totals**, **Export**), month-grouped expense list with swipe-to-delete / undo toast, and simplified debt breakdown cards.
- **Add / Edit Expense bottom sheet**: Spring slide-up modal with auto-focused amount input, category auto-icon picker, currency selector, payer chooser (single or multiple payers), and animated segmented split-method switcher (**Equally**, **Exact**, **Percent**, **Shares**, **Itemized**) showing real-time remaining balance validation.
- **Settle Up flow**: One-tap pre-filled settlement sheet from any balance row with payment method selector (Cash, UPI, Venmo, Bank), confirmation confetti/checkmark spring animation, and instant optimistic balance update.
- **Friends & Activity screens**: Friend-level net balances across shared groups + 1:1 expenses; chronological Activity feed with inline expense detail drawer and live comment thread.

## 4. Events, secrets, and integrations

- **Audit events**: Every expense create/edit/delete, settlement, and group join emits an event to `events-worker` so both the Activity feed and workspace audit log stay consistent.
- **Notifications**: Reminder triggers call `notifications-worker` over its existing service binding (in-app notifications by default; email delivery activates automatically if an email provider secret is later configured).
- **Secrets**: Zero new third-party secrets required for OS1–OS3. Everything runs on Cloudflare Workers, D1, and KV.

## 5. Alternatives considered and rejected

1. **Dedicated 13th Worker (`apps/ledger-worker`) vs. extending `apps/projects-worker`**: Rejected adding a new Worker for v1 because it duplicates `wrangler.template.jsonc`, `component.yaml`, service bindings, and CI deploy lanes without a scaling or tenancy boundary. Reusing `projects-worker` ships faster and can be extracted later if ledger traffic warrants it.
2. **React Native / Expo separate mobile app vs. Mobile-first PWA in `apps/web-console-next`**: Rejected a separate native binary for v1 because App Store / Play Store signing and dual codebases would block instant Cloudflare deployment. A mobile-first PWA with `framer-motion` spring physics, touch gestures, safe-area insets, and installable manifest delivers native-feeling mobile + web from a single codebase; Capacitor can wrap the same bundle later if store distribution is needed.
3. **Floating-point amounts vs. integer minor units (`amount_cents`)**: Rejected floats because 3-way splits (`100 / 3`) accumulate rounding errors across hundreds of expenses. Deterministic remainder allocation in integer cents guarantees exact zero-sum ledgers.

## 6. Out of scope

- Live bank/UPI/Venmo payment initiation (settlements record payments made externally; payment rails are a future epic).
- Automatic OCR receipt scanning via paid vision APIs (receipt URLs/attachments are supported; AI OCR is deferred).
- Live FX rate conversion APIs (multi-currency balances are tracked accurately per currency).
