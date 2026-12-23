import type { SplitExpenseCategory } from "@saas/contracts/splits";
import { createNotifications, CURRENCY_SYMBOLS, type NewNotification } from "./notifications.js";

// The monthly summary (AU-4), a step of the daily job in scheduled.ts.
//
// Each person with a share in last month's expenses gets one notification:
// "Your November: ₹12,400 across 34 expenses. Most on Dining."
//
// - The sums are the person's own share, as the Insights page counts it:
//   every expense that isn't deleted and where their share is above zero,
//   by the expense's own date. Months are UTC.
// - Money is never converted. The amount is in the currency they used in the
//   most expenses that month; the others are only counted ("and 2 expenses
//   in USD").
// - split_monthly_summaries holds one row per person per month. A person is
//   claimed there before they are written to, so a second run the same day,
//   or two runs at once, send nothing twice.
// - The step sends on the 1st to the 7th (UTC), so a run missed on the 1st is
//   caught up within the week. After the 7th it does nothing for that month
//   and marks nobody: a summary of November is not news on 23 December.
// - A person who turned the type off is still marked, so they are not worked
//   out again every day of the month.

/** People handled per run: the next day's run takes the rest. */
const BATCH = 500;
/** People per statement. A claim binds three values each, and D1 allows 100. */
const CHUNK = 30;
/** The last day of the month (UTC) a summary of the month before is still sent on. */
const LAST_SEND_DAY = 7;
/** Other currencies named in the sentence before "and N more currencies". */
const OTHER_CURRENCIES = 3;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The app's names for the categories (CATEGORY_META in web-console-next's splits-format.ts). */
const CATEGORY_LABELS: Record<SplitExpenseCategory, string> = {
  food: "Dining",
  groceries: "Groceries",
  transport: "Transport",
  lodging: "Stay",
  utilities: "Bills",
  entertainment: "Fun",
  general: "General",
};

export interface MonthlySummaryResult {
  /** The month summarized, `YYYY-MM`. */
  month: string;
  /** Notifications written. */
  sent: number;
  /** People marked without one: they turned the type off. */
  skipped: number;
  /** True when more people were waiting than one run handles. */
  more: boolean;
  /** False after the 7th: too late in the month, so nothing was looked at. */
  open: boolean;
}

interface SumRow {
  user_id: string;
  org_id: string;
  currency: string;
  category: string;
  n: number;
  cents: number;
}

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");
const pad = (n: number) => String(n).padStart(2, "0");

/** The calendar month before `now`'s, in UTC: its `YYYY-MM`, name, and first days as bounds. */
export function previousMonth(now: Date): { month: string; name: string; start: string; end: string } {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const py = m === 0 ? y - 1 : y;
  const pm = m === 0 ? 11 : m - 1;
  const month = `${py}-${pad(pm + 1)}`;
  return { month, name: MONTHS[pm]!, start: `${month}-01`, end: `${y}-${pad(m + 1)}-01` };
}

/** "₹12,400", "$1,234.50", "1,200 CHF": grouped, and without ".00" on a whole amount. Rupees group the Indian way. */
export function summaryMoney(cents: number, currency: string): string {
  const code = currency.toUpperCase();
  const whole = String(Math.floor(Math.abs(cents) / 100));
  const fraction = Math.abs(cents) % 100;
  let grouped: string;
  if (code === "INR" && whole.length > 3) {
    grouped = `${whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${whole.slice(-3)}`;
  } else {
    grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  const amount = fraction === 0 ? grouped : `${grouped}.${pad(fraction)}`;
  const sym = CURRENCY_SYMBOLS[code];
  return sym ? `${sym}${amount}` : `${amount} ${code}`;
}

const expenses = (n: number) => `${n} ${n === 1 ? "expense" : "expenses"}`;

/** The sentence for one person, and what it was built from. Null when they have nothing to sum. */
export function summarize(rows: readonly SumRow[]): { body: string; currency: string; cents: number; orgId: string } | null {
  const byCurrency = new Map<string, { n: number; cents: number; categories: Map<string, number> }>();
  const byOrg = new Map<string, number>();
  for (const r of rows) {
    const code = r.currency.toUpperCase();
    const c = byCurrency.get(code) ?? { n: 0, cents: 0, categories: new Map<string, number>() };
    c.n += r.n;
    c.cents += r.cents;
    c.categories.set(r.category, (c.categories.get(r.category) ?? 0) + r.cents);
    byCurrency.set(code, c);
    byOrg.set(r.org_id, (byOrg.get(r.org_id) ?? 0) + r.n);
  }
  // Most used first, as Insights orders them: by expenses, then by code.
  const ranked = [...byCurrency.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]));
  const main = ranked[0];
  if (!main) return null;
  const [currency, sum] = main;

  const others = ranked.slice(1);
  const named = others.slice(0, OTHER_CURRENCIES).map(([code, c], i) => (i === 0 ? `${expenses(c.n)} in ${code}` : `${c.n} in ${code}`));
  const unnamed = others.length - named.length;
  if (unnamed > 0) named.push(`${unnamed} more ${unnamed === 1 ? "currency" : "currencies"}`);
  const also = named.length === 0 ? "" : `, and ${named.length > 2 ? `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}` : named.join(" and ")}`;

  // Biggest share first, then by name, as Insights orders categories.
  const categories = [...sum.categories.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const top = CATEGORY_LABELS[categories[0]![0] as SplitExpenseCategory] ?? "General";
  const most = categories.length === 1 ? `All on ${top}.` : `Most on ${top}.`;

  const orgId = [...byOrg.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
  return { body: `${summaryMoney(sum.cents, currency)} across ${expenses(sum.n)}${also}. ${most}`, currency, cents: sum.cents, orgId };
}

const SHARES = `FROM split_expenses e JOIN split_expense_shares s ON s.expense_id = e.id
  WHERE e.deleted_at IS NULL AND e.expense_date >= ? AND e.expense_date < ? AND s.owed_cents > 0`;

export async function sendMonthlySummaries(db: D1Database, now: Date): Promise<MonthlySummaryResult> {
  const { month, name, start, end } = previousMonth(now);
  if (now.getUTCDate() > LAST_SEND_DAY) return { month, sent: 0, skipped: 0, more: false, open: false };
  // Real accounts with a share last month and no row for it yet. Placeholder
  // people (frn_…) have no inbox.
  const waiting = await db
    .prepare(
      `SELECT DISTINCT s.user_id ${SHARES}
         AND s.user_id NOT LIKE 'frn\\_%' ESCAPE '\\'
         AND NOT EXISTS (SELECT 1 FROM split_monthly_summaries m WHERE m.user_id = s.user_id AND m.month = ?)
       ORDER BY s.user_id LIMIT ?`,
    )
    .bind(start, end, month, BATCH + 1)
    .all<{ user_id: string }>();
  const people = (waiting.results ?? []).map((r) => r.user_id);
  const more = people.length > BATCH;

  const result: MonthlySummaryResult = { month, sent: 0, skipped: 0, more, open: true };
  const at = now.toISOString();
  for (const part of chunks(people.slice(0, BATCH), CHUNK)) {
    // Claim first: only the people this run marked are written to.
    const claimed = (
      await db
        .prepare(
          `INSERT OR IGNORE INTO split_monthly_summaries (user_id, month, sent_at) VALUES ${part.map(() => "(?, ?, ?)").join(", ")} RETURNING user_id`,
        )
        .bind(...part.flatMap((u) => [u, month, at]))
        .all<{ user_id: string }>()
    ).results?.map((r) => r.user_id) ?? [];
    if (claimed.length === 0) continue;

    /** Hand people back to the next run when they could not be written to. */
    const release = (users: string[]) =>
      db
        .prepare(`DELETE FROM split_monthly_summaries WHERE month = ? AND user_id IN (${marks(users.length)})`)
        .bind(month, ...users)
        .run()
        .catch(() => undefined);

    let sums: SumRow[];
    try {
      sums = (
        await db
          .prepare(
            `SELECT s.user_id, e.org_id, e.currency, e.category, COUNT(DISTINCT e.id) AS n, SUM(s.owed_cents) AS cents ${SHARES}
               AND s.user_id IN (${marks(claimed.length)})
             GROUP BY s.user_id, e.org_id, e.currency, e.category`,
          )
          .bind(start, end, ...claimed)
          .all<SumRow>()
      ).results ?? [];
    } catch (err) {
      await release(claimed);
      throw err;
    }

    // A notification row belongs to an org: the one most of the person's month was in.
    const byOrg = new Map<string, NewNotification[]>();
    for (const user of claimed) {
      const s = summarize(sums.filter((r) => r.user_id === user));
      if (!s) continue;
      byOrg.set(s.orgId, [
        ...(byOrg.get(s.orgId) ?? []),
        {
          recipientUserId: user,
          type: "monthly_summary",
          title: `Your ${name}`,
          body: s.body,
          actorUserId: "spliteco",
          actorName: "SplitEco",
          amountCents: s.cents,
          currency: s.currency,
        },
      ]);
    }
    let written = 0;
    let released = 0;
    for (const [orgUuid, items] of byOrg) {
      try {
        written += await createNotifications(db, orgUuid, items);
      } catch (err) {
        console.warn("summary.run: notify failed", err);
        await release(items.map((n) => n.recipientUserId));
        released += items.length;
      }
    }
    result.sent += written;
    result.skipped += claimed.length - released - written;
  }
  return result;
}
