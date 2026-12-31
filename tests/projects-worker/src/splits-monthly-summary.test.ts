/**
 * AU-4: the monthly summary, against in-memory SQLite with the real migrations.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { handleSplitsRoute } from "../../../apps/projects-worker/src/splits/router.js";
import { sendMonthlySummaries, summaryMoney } from "../../../apps/projects-worker/src/splits/monthly-summary.js";
import { notificationUrl } from "../../../apps/projects-worker/src/splits/notifications.js";
import { runDaily } from "../../../apps/projects-worker/src/splits/scheduled.js";
import { orgPublicId } from "../../../apps/projects-worker/src/ids.js";

// node:sqlite (Node 22.5+) — typed locally because this package pins @types/node 20.
interface SqliteStatement {
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
  run(...params: unknown[]): unknown;
}
interface SqliteDb {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
}
const { DatabaseSync } = (
  process as unknown as { getBuiltinModule(id: string): { DatabaseSync: new (path: string) => SqliteDb } }
).getBuiltinModule("node:sqlite");

// Jest runs from tests/projects-worker.
const migrations = join(process.cwd(), "../../packages/db/src/migrations");

type Row = Record<string, unknown>;

/** Just enough of D1: prepare/bind/all/first/run and batch. `without` leaves a migration out. */
function d1(without?: string): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  for (const m of readdirSync(migrations).filter((n) => n.includes("_opensplit_") && n !== without).sort()) {
    sqlite.exec(readFileSync(join(migrations, m, "up.sql"), "utf8"));
  }
  const stmt = (sql: string, args: unknown[] = []) => {
    const params = args.map((a) => (a === undefined ? null : a));
    return {
      bind: (...next: unknown[]) => stmt(sql, next),
      all: async () => ({ results: sqlite.prepare(sql).all(...params) as Row[] }),
      first: async () => (sqlite.prepare(sql).get(...params) as Row | undefined) ?? null,
      run: async () => {
        const info = sqlite.prepare(sql).run(...params) as { changes?: number | bigint };
        return { success: true, meta: { changes: Number(info.changes ?? 0) } };
      },
    };
  };
  return {
    prepare: (sql: string) => stmt(sql),
    batch: async (list: Array<{ all: () => Promise<unknown> }>) => {
      const out: unknown[] = [];
      for (const s of list) out.push(await s.all());
      return out;
    },
  } as unknown as D1Database;
}

const ORG_UUID = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const OTHER_ORG = "0a1b2c3d-4e5f-4a6b-8c7d-9e8f7a6b5c4d";
const ORG = orgPublicId(ORG_UUID);
const ME = "usr_me";
const BOB = "usr_bob";

async function call(db: D1Database, method: string, path: string, body?: unknown, as = ME) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${ORG}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": "me@example.com" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    {
      PLATFORM_DB: db,
      MEMBERSHIP_WORKER: { fetch: async () => Response.json({ data: { memberships: [{ orgId: ORG_UUID, role: "owner" }] } }) },
    } as never,
    "req_test",
    { subjectId: as, subjectType: "user" },
  );
  const text = await res.text();
  const json = (text ? JSON.parse(text) : {}) as { data?: Record<string, unknown> };
  return { status: res.status, data: json.data as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

interface Summary {
  type: string;
  title: string;
  body: string;
  amountCents: number | null;
  currency: string | null;
  actorName: string | null;
  groupId: string | null;
}
const inbox = async (db: D1Database, as = ME) =>
  ((await call(db, "GET", "/notifications", undefined, as)).data.notifications as Summary[]).filter((n) => n.type === "monthly_summary");

let seq = 0;
/** One expense, written straight to the ledger, with a share per person. */
async function expense(
  db: D1Database,
  day: string,
  shares: Record<string, number>,
  opts: { currency?: string; category?: string; deleted?: boolean; org?: string } = {},
) {
  const id = `exp_${++seq}`;
  const org = opts.org ?? ORG_UUID;
  const total = Object.values(shares).reduce((a, b) => a + b, 0);
  await db
    .prepare(
      `INSERT INTO split_expenses (id, org_id, description, category, currency, amount_cents, paid_by_user_id, expense_date, created_by, deleted_at)
       VALUES (?, ?, 'Thing', ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, org, opts.category ?? "general", opts.currency ?? "INR", total, ME, day, ME, opts.deleted ? "2026-11-30T00:00:00.000Z" : null)
    .run();
  for (const [user, cents] of Object.entries(shares)) {
    await db
      .prepare(`INSERT INTO split_expense_shares (id, org_id, expense_id, user_id, owed_cents) VALUES (?, ?, ?, ?, ?)`)
      .bind(`shr_${id}_${user}`, org, id, user, cents)
      .run();
  }
  return id;
}

const FIRST = new Date("2026-12-01T21:17:00.000Z");

describe("AU-4: a summary of last month", () => {
  it("sends each person one summary: their share, the count and the top category", async () => {
    const db = d1();
    await expense(db, "2026-11-03", { [ME]: 500000, [BOB]: 100000 }, { category: "food" });
    await expense(db, "2026-11-14", { [ME]: 300000 }, { category: "food" });
    await expense(db, "2026-11-30", { [ME]: 440000, [BOB]: 250000, frn_asha: 10000 }, { category: "lodging" });
    // Not November, deleted, or no share: none of these count.
    await expense(db, "2026-10-31", { [ME]: 999900 }, { category: "transport" });
    await expense(db, "2026-12-01", { [ME]: 999900 }, { category: "transport" });
    await expense(db, "2026-11-10", { [ME]: 999900 }, { category: "transport", deleted: true });
    await expense(db, "2026-11-11", { [ME]: 0, [BOB]: 5000 }, { category: "utilities" });

    expect(await sendMonthlySummaries(db, FIRST)).toEqual({ month: "2026-11", sent: 2, skipped: 0, more: false, open: true });

    const mine = await inbox(db);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      title: "Your November",
      body: "₹12,400 across 3 expenses. Most on Dining.",
      amountCents: 1240000,
      currency: "INR",
      actorName: "SplitEco",
      groupId: null,
    });
    // Bob's biggest share was the stay, and the ₹50 bill counts for him.
    expect((await inbox(db, BOB))[0]!.body).toBe("₹3,550 across 3 expenses. Most on Stay.");
    // The placeholder person has no inbox and is not marked.
    const marked = (await db.prepare(`SELECT user_id FROM split_monthly_summaries ORDER BY user_id`).all<Row>()).results;
    expect(marked.map((r) => r.user_id)).toEqual([BOB, ME]);
  });

  it("sends nothing on a second run, the same day or later in the week", async () => {
    const db = d1();
    await expense(db, "2026-11-03", { [ME]: 5000 });
    expect(await sendMonthlySummaries(db, FIRST)).toMatchObject({ sent: 1 });
    expect(await sendMonthlySummaries(db, FIRST)).toMatchObject({ sent: 0, skipped: 0 });
    expect(await sendMonthlySummaries(db, new Date("2026-12-05T21:17:00.000Z"))).toMatchObject({ sent: 0, open: true });
    expect(await inbox(db)).toHaveLength(1);
  });

  it("sends nothing to a person with no expenses last month", async () => {
    const db = d1();
    await expense(db, "2026-10-20", { [ME]: 5000 });
    await expense(db, "2026-11-20", { [BOB]: 5000 });
    expect(await sendMonthlySummaries(db, FIRST)).toMatchObject({ sent: 1 });
    expect(await inbox(db)).toHaveLength(0);
    expect(await inbox(db, BOB)).toHaveLength(1);
  });

  it("uses the most-used currency and only counts the others", async () => {
    const db = d1();
    // Three small rupee expenses, two big dollar ones, one in euros: rupees are used most.
    for (const day of ["2026-11-01", "2026-11-02", "2026-11-03"]) await expense(db, day, { [ME]: 10000 }, { category: "groceries" });
    await expense(db, "2026-11-04", { [ME]: 9000000 }, { currency: "USD", category: "lodging" });
    await expense(db, "2026-11-05", { [ME]: 9000000 }, { currency: "USD", category: "lodging" });
    await sendMonthlySummaries(db, FIRST);
    expect((await inbox(db))[0]).toMatchObject({ body: "₹300 across 3 expenses, and 2 expenses in USD. All on Groceries.", currency: "INR", amountCents: 30000 });

    // A tie goes to the code that sorts first, as on Insights; several others are listed.
    const db2 = d1();
    await expense(db2, "2026-11-04", { [ME]: 1250 }, { currency: "USD", category: "entertainment" });
    await expense(db2, "2026-11-05", { [ME]: 700 }, { currency: "EUR", category: "utilities" });
    await expense(db2, "2026-11-06", { [ME]: 5000 }, { currency: "INR" });
    await sendMonthlySummaries(db2, FIRST);
    expect((await inbox(db2))[0]!.body).toBe("€7 across 1 expense, and 1 expense in INR and 1 in USD. All on Bills.");
  });

  it("catches up a missed 1st within the first week, and moves on with the next month", async () => {
    const db = d1();
    await expense(db, "2026-11-20", { [ME]: 5000 }, { category: "entertainment" });
    await expense(db, "2026-12-20", { [ME]: 7000 }, { category: "transport" });
    // The job did not run on the 1st or the 2nd.
    expect(await sendMonthlySummaries(db, new Date("2026-12-03T21:17:00.000Z"))).toMatchObject({ month: "2026-11", sent: 1, open: true });
    expect(await sendMonthlySummaries(db, new Date("2026-12-07T21:17:00.000Z"))).toMatchObject({ month: "2026-11", sent: 0, open: true });
    // January's first run is about December, across the year's end.
    expect(await sendMonthlySummaries(db, new Date("2027-01-01T21:17:00.000Z"))).toMatchObject({ month: "2026-12", sent: 1 });
    const mine = await inbox(db);
    expect(mine.map((n) => `${n.title}: ${n.body}`).sort()).toEqual([
      "Your December: ₹70 across 1 expense. All on Transport.",
      "Your November: ₹50 across 1 expense. All on Fun.",
    ]);
  });

  it("sends nothing after the 7th, and marks nobody", async () => {
    const db = d1();
    await expense(db, "2026-11-20", { [ME]: 5000 });
    await expense(db, "2026-12-20", { [ME]: 7000 });
    // A first deploy on 23 December: November is old news.
    for (const day of ["2026-12-08T00:00:00.000Z", "2026-12-23T21:17:00.000Z", "2026-12-31T23:59:59.000Z"]) {
      expect(await sendMonthlySummaries(db, new Date(day))).toEqual({ month: "2026-11", sent: 0, skipped: 0, more: false, open: false });
    }
    expect(await inbox(db)).toHaveLength(0);
    expect((await db.prepare(`SELECT COUNT(*) AS n FROM split_monthly_summaries`).first<Row>())!.n).toBe(0);
    // The last day of the window still sends; and 1 January sends December.
    const db2 = d1();
    await expense(db2, "2026-11-20", { [ME]: 5000 });
    expect(await sendMonthlySummaries(db2, new Date("2026-12-07T23:59:59.000Z"))).toMatchObject({ sent: 1, open: true });
    expect(await sendMonthlySummaries(db, new Date("2027-01-01T21:17:00.000Z"))).toMatchObject({ month: "2026-12", sent: 1 });
    expect((await inbox(db)).map((n) => n.title)).toEqual(["Your December"]);
  });

  it("can be turned off, and is listed with the other types", async () => {
    const db = d1();
    const prefs = (await call(db, "GET", "/notification-preferences")).data.preferences as Record<string, boolean>;
    expect(prefs.monthly_summary).toBe(true);
    expect((await call(db, "PUT", "/notification-preferences", { preferences: { monthly_summary: false } })).data.preferences).toMatchObject({
      monthly_summary: false,
      reminder: true,
    });
    await expense(db, "2026-11-20", { [ME]: 5000, [BOB]: 5000 });
    // Bob still gets his; I am marked, so I am not worked out again tomorrow.
    expect(await sendMonthlySummaries(db, FIRST)).toEqual({ month: "2026-11", sent: 1, skipped: 1, more: false, open: true });
    expect(await inbox(db)).toHaveLength(0);
    expect(await inbox(db, BOB)).toHaveLength(1);
    expect(await sendMonthlySummaries(db, FIRST)).toMatchObject({ sent: 0, skipped: 0 });
  });

  it("adds up a person's month across orgs into one summary", async () => {
    const db = d1();
    await expense(db, "2026-11-01", { [ME]: 10000 }, { category: "food" });
    await expense(db, "2026-11-02", { [ME]: 20000 }, { category: "food", org: OTHER_ORG });
    await expense(db, "2026-11-03", { [ME]: 5000 }, { category: "transport", org: OTHER_ORG });
    expect(await sendMonthlySummaries(db, FIRST)).toMatchObject({ sent: 1 });
    const rows = (await db.prepare(`SELECT org_id, body FROM split_notifications WHERE type = 'monthly_summary'`).all<Row>()).results;
    expect(rows).toEqual([{ org_id: OTHER_ORG, body: "₹350 across 3 expenses. Most on Dining." }]);
  });

  it("works in bounded batches and takes the rest on the next run", async () => {
    const db = d1();
    for (let i = 0; i < 520; i++) {
      const user = `usr_p${String(i).padStart(4, "0")}`;
      await db.prepare(`INSERT INTO split_expenses (id, org_id, description, currency, amount_cents, paid_by_user_id, expense_date, created_by)
        VALUES (?, ?, 'Thing', 'INR', 100, ?, '2026-11-09', ?)`).bind(`exp_b${i}`, ORG_UUID, user, user).run();
      await db.prepare(`INSERT INTO split_expense_shares (id, org_id, expense_id, user_id, owed_cents) VALUES (?, ?, ?, ?, 100)`)
        .bind(`shr_b${i}`, ORG_UUID, `exp_b${i}`, user).run();
    }
    expect(await sendMonthlySummaries(db, FIRST)).toEqual({ month: "2026-11", sent: 500, skipped: 0, more: true, open: true });
    expect(await sendMonthlySummaries(db, new Date("2026-12-02T21:17:00.000Z"))).toEqual({ month: "2026-11", sent: 20, skipped: 0, more: false, open: true });
    const n = await db.prepare(`SELECT COUNT(*) AS n, COUNT(DISTINCT recipient_user_id) AS people FROM split_notifications`).first<Row>();
    expect(n).toEqual({ n: 520, people: 520 });
  });

  it("formats money grouped, without .00, rupees the Indian way", () => {
    expect(summaryMoney(1240000, "INR")).toBe("₹12,400");
    expect(summaryMoney(12345678950, "inr")).toBe("₹12,34,56,789.50");
    expect(summaryMoney(123456705, "USD")).toBe("$1,234,567.05");
    expect(summaryMoney(99, "EUR")).toBe("€0.99");
    expect(summaryMoney(120000, "CHF")).toBe("1,200 CHF");
  });

  it("opens Insights from a push", () => {
    expect(notificationUrl({ type: "monthly_summary" })).toBe("/orgs?insights=1");
    expect(notificationUrl({ type: "reminder" })).toBe("/orgs");
  });

  it("opens a split from a push, in its group or by itself", () => {
    expect(notificationUrl({ type: "expense_added", groupId: "g1", expenseId: "e1" })).toBe("/orgs?group=g1&expense=e1");
    expect(notificationUrl({ type: "expense_added", groupId: null, expenseId: "e1" })).toBe("/orgs?expense=e1");
    expect(notificationUrl({ type: "expense_deleted", groupId: null, expenseId: "e1" })).toBe("/orgs");
  });

  it("is forgotten with the account", async () => {
    const db = d1();
    await expense(db, "2026-11-20", { [ME]: 5000, [BOB]: 5000 });
    await sendMonthlySummaries(db, FIRST);
    expect((await call(db, "POST", "/account/forget")).status).toBe(200);
    const left = (await db.prepare(`SELECT user_id FROM split_monthly_summaries`).all<Row>()).results;
    expect(left).toEqual([{ user_id: BOB }]);
  });
});

describe("AU-4: the step in the daily job", () => {
  // The job's log lines, caught (no jest global under ESM).
  let log: Row[] = [];
  let error: Row[] = [];
  /* eslint-disable no-console */
  const real = { log: console.log, error: console.error };
  beforeEach(() => {
    log = [];
    error = [];
    console.log = (line: unknown) => void log.push(JSON.parse(String(line)) as Row);
    console.error = (line: unknown) => void error.push(JSON.parse(String(line)) as Row);
  });
  afterEach(() => Object.assign(console, real));
  /* eslint-enable no-console */

  it("runs from runDaily with its own log line", async () => {
    const db = d1();
    await expense(db, "2026-11-20", { [ME]: 5000 });
    await runDaily({ PLATFORM_DB: db } as never, FIRST);
    expect(log.find((l) => l.job === "summary.run")).toMatchObject({ month: "2026-11", sent: 1, skipped: 0, more: false, open: true });
    expect(await inbox(db)).toHaveLength(1);
  });

  it("logs a failure and leaves the other steps alone when its table is missing", async () => {
    const db = d1("430_opensplit_monthly_summaries");
    await expense(db, "2026-11-20", { [ME]: 5000 });
    await expect(runDaily({ PLATFORM_DB: db } as never, FIRST)).resolves.toBeUndefined();
    expect(error.find((l) => l.job === "summary.run")).toMatchObject({ failed: true });
    expect(log.some((l) => l.job === "bills.sweep")).toBe(true);
    // Account deletion does not depend on the table either.
    expect((await call(db, "POST", "/account/forget")).status).toBe(200);
  });
});
