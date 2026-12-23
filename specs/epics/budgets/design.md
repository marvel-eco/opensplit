# Design

## 1. What a budget is
A budget is **one person's monthly limit on their own share**, for one
category or for everything, in one currency. It is yours alone, like bills
and notifications: the same budgets whichever group or org you are looking at.

- Period: the calendar month, in the phone's time zone, as Insights' pace uses.
- Measured against **your share**, the number Insights already shows, not the
  bill's total and not what you paid.
- One budget per category and currency, plus one "everything" budget per
  currency. Expenses in another currency don't count toward it; nothing is
  converted.

## 2. Storage and API
Migration 440 adds:

```sql
CREATE TABLE IF NOT EXISTS split_budgets (
  user_id     TEXT NOT NULL,
  category    TEXT NOT NULL,   -- a SplitExpenseCategory, or 'all'
  currency    TEXT NOT NULL,
  limit_cents INTEGER NOT NULL,
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (user_id, category, currency)
);
```

Routes under `/v1/organizations/{org}/splits`, the caller's own rows only:

- `GET /budgets` lists them.
- `PUT /budgets` `{ category, currency, limitCents }` sets one (1 to
  100,000,000,000 minor units).
- `DELETE /budgets?category=&currency=` removes one.

Types go in `packages/contracts/src/splits.ts` and methods in
`packages/sdk/src/splits.ts`, as for every splits route. `forgetAccount`
removes the person's budgets.

The server stores limits only. **Spent and pace are worked out on the phone**
from the expenses Insights already has (`lib/insights.ts`), so a budget meter
can never disagree with the chart beside it.

**Rejected:** computing "spent" on the server now. It would duplicate the
Insights sums in SQL before CH-6 gives them a home; BG2's alerts are the point
at which the server needs them.

## 3. On the Insights page
A **Budgets** section under the pace line, for the currency being shown:

- Each budget is a meter: the name, "₹4,200 of ₹6,000", and a thin bar. The
  bar is teal, coral once spent passes the limit.
- Under it, one line from the pace: "On pace for ₹7,100: ₹1,100 over" in
  coral, or "On pace to stay under" in muted text. No pace line in the first
  two days of a month, as on the page's own pace.
- The meter always shows **this calendar month**, whatever range the page's
  switch is on, and says so ("this month").
- "Add a budget" opens a small sheet: category (or Everything), amount, Save.
  Tapping a meter opens the same sheet with Remove.
- With no budgets the section is one quiet row: "Set a monthly budget".
- A meter is a bar with its figures printed beside it, never colour alone.

Pure helpers (budget progress, pace against a limit) go in `lib/insights.ts`
or a sibling and are tested in `tests/web-console-next`.

## 4. Alerts (BG2, later)
A notification when a budget passes 80% and 100%, once each per month. It
needs the server to know what was spent, so it follows CH-6.
