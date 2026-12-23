/**
 * SplitEco repeating expenses (AU-2): the daily job adds each due rule's
 * expense once, moves the rule on, and pauses a rule that can't run. Against
 * in-memory SQLite with the real migrations.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { handleSplitsRoute } from "../../../apps/projects-worker/src/splits/router.js";
import { dueDates, nextDate, runRecurring } from "../../../apps/projects-worker/src/splits/recurring-run.js";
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

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Just enough of D1 for the splits router: prepare/bind/all/first/run and batch. */
function d1(opts: { upTo?: string } = {}): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  for (const m of readdirSync(migrations).filter((n) => n.includes("_opensplit_")).sort()) {
    if (opts.upTo && m > opts.upTo) continue;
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
    // Like D1: run each in order, return each statement's rows.
    batch: async (list: Array<{ all: () => Promise<unknown> }>) => {
      const out: unknown[] = [];
      for (const s of list) out.push(await s.all());
      return out;
    },
  } as unknown as D1Database;
}

const ORG_UUID = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const ORG = orgPublicId(ORG_UUID);
const ME = "usr_me";
const ASHA = "usr_asha";
const BEN = "usr_ben";
const GROUP = "grp_flat";

function env(db: D1Database) {
  return {
    PLATFORM_DB: db,
    MEMBERSHIP_WORKER: {
      fetch: async () => Response.json({ data: { memberships: [{ orgId: ORG_UUID, role: "owner" }] } }),
    },
  } as never;
}

async function call(db: D1Database, method: string, path: string, body?: unknown, as = ME) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${ORG}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": "me@example.com" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    env(db),
    "req_test",
    { subjectId: as, subjectType: "user" },
  );
  const text = await res.text();
  const json = (text ? JSON.parse(text) : {}) as { data?: Row; error?: { code: string; message?: string; details?: Row } };
  return { status: res.status, data: json.data as Row, error: json.error };
}

const all = async (db: D1Database, sql: string, ...args: unknown[]) => ((await db.prepare(sql).bind(...args).all<Row>()).results ?? []) as Row[];

/** A flat of three, made directly: the group API is covered elsewhere. */
async function seedGroup(db: D1Database, id = GROUP, people = [ME, ASHA, BEN]) {
  await db
    .prepare(`INSERT INTO split_groups (id, org_id, name, type, default_currency, invite_code, created_by) VALUES (?, ?, ?, 'home', 'INR', ?, ?)`)
    .bind(id, ORG_UUID, id === GROUP ? "Flat" : id, `CODE${id}`, ME)
    .run();
  for (const u of people) {
    await db
      .prepare(`INSERT INTO split_group_members (id, org_id, group_id, user_id, display_name, role) VALUES (?, ?, ?, ?, ?, 'member')`)
      .bind(`gm_${id}_${u}`, ORG_UUID, id, u, u.replace("usr_", ""))
      .run();
  }
}

const RENT = {
  groupId: GROUP,
  description: "Rent",
  category: "utilities",
  currency: "INR",
  amountCents: 3_000_000,
  splitMethod: "equal",
  paidByUserId: ME,
  participants: [{ userId: ME }, { userId: ASHA }, { userId: BEN }],
};

let n = 0;
/** A rule as an older app left it: nothing linked, nothing run. */
async function seedRule(db: D1Database, over: Row = {}): Promise<string> {
  const id = `rec_${++n}`;
  const template = over.template ?? RENT;
  await db
    .prepare(
      `INSERT INTO split_recurring_rules (id, org_id, group_id, description, currency, amount_cents, template_json, cadence, next_run_date, active, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      ORG_UUID,
      "groupId" in over ? over.groupId : GROUP,
      template.description ?? "Rent",
      template.currency ?? "INR",
      template.amountCents ?? 3_000_000,
      typeof template === "string" ? template : JSON.stringify(template),
      over.cadence ?? "monthly",
      over.nextRunDate ?? "2026-12-23",
      over.active ?? 1,
      over.createdBy ?? ME,
      over.createdAt ?? "2026-01-01T00:00:00.000Z",
      over.createdAt ?? "2026-01-01T00:00:00.000Z",
    )
    .run();
  return id;
}

const rule = async (db: D1Database, id: string) => (await all(db, `SELECT * FROM split_recurring_rules WHERE id = ?`, id))[0]!;
const expensesOf = (db: D1Database, id: string) => all(db, `SELECT * FROM split_expenses WHERE recurring_rule_id = ? ORDER BY expense_date`, id);
const at = (day: string) => new Date(`${day}T21:17:00.000Z`);
const TODAY = "2026-12-23";

describe("the dates a rule moves through", () => {
  it("weekly is 7 days on and biweekly 14, across months and years", () => {
    expect(nextDate("2026-12-23", "weekly", 23)).toBe("2026-12-30");
    expect(nextDate("2026-12-30", "weekly", 30)).toBe("2027-01-06");
    expect(nextDate("2026-12-23", "biweekly", 23)).toBe("2027-01-06");
    expect(nextDate("2028-02-22", "weekly", 22)).toBe("2028-02-29");
  });

  it("monthly keeps the day of the month", () => {
    expect(nextDate("2026-11-05", "monthly", 5)).toBe("2026-12-05");
    expect(nextDate("2026-12-05", "monthly", 5)).toBe("2027-01-05");
  });

  it("monthly on the 31st settles for the month's last day and returns to the 31st", () => {
    let d = "2027-01-31";
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) seen.push((d = nextDate(d, "monthly", 31)));
    expect(seen).toEqual(["2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31", "2027-06-30"]);
    expect(nextDate("2028-01-31", "monthly", 31)).toBe("2028-02-29"); // a leap year
    expect(nextDate("2027-01-30", "monthly", 30)).toBe("2027-02-28");
    expect(nextDate("2027-02-28", "monthly", 30)).toBe("2027-03-30");
  });

  it("yearly keeps the day, and 29 Feb comes back in the next leap year", () => {
    expect(nextDate("2026-12-23", "yearly", 23)).toBe("2027-12-23");
    expect(nextDate("2028-02-29", "yearly", 29)).toBe("2029-02-28");
    expect(nextDate("2031-02-28", "yearly", 29)).toBe("2032-02-29");
  });

  it("an overdue rule has one date to run, the most recent, and the next is after today", () => {
    expect(dueDates("2026-12-23", "weekly", 23, "2026-12-23")).toEqual({ run: "2026-12-23", next: "2026-12-30" });
    expect(dueDates("2026-09-10", "monthly", 10, "2026-12-23")).toEqual({ run: "2026-12-10", next: "2027-01-10" });
    expect(dueDates("2026-08-31", "monthly", 31, "2026-12-23")).toEqual({ run: "2026-11-30", next: "2026-12-31" });
    expect(dueDates("2026-12-01", "biweekly", 1, "2026-12-23")).toEqual({ run: "2026-12-15", next: "2026-12-29" });
    expect(dueDates("2023-03-01", "yearly", 1, "2026-12-23")).toEqual({ run: "2026-03-01", next: "2027-03-01" });
  });
});

describe("a due rule adds its expense", () => {
  it.each([
    ["weekly", "2026-12-30"],
    ["biweekly", "2027-01-06"],
    ["monthly", "2027-01-23"],
    ["yearly", "2027-12-23"],
  ])("%s: one expense dated the due day, and the rule moves to %s", async (cadence, next) => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db, { cadence, nextRunDate: TODAY });
    expect(await runRecurring(db, at(TODAY))).toEqual({ due: 1, created: 1, skipped: 0, paused: 0, failed: 0 });

    const made = await expensesOf(db, id);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({
      org_id: ORG_UUID,
      group_id: GROUP,
      description: "Rent",
      category: "utilities",
      currency: "INR",
      amount_cents: 3_000_000,
      split_method: "equal",
      paid_by_user_id: ME,
      created_by: ME,
      expense_date: TODAY,
      status: "finalized",
      deleted_at: null,
    });
    expect(await rule(db, id)).toMatchObject({ next_run_date: next, active: 1 });
  });

  it("saves it as a person's own save would: shares, payer, balances and the others told", async () => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db);
    await runRecurring(db, at(TODAY));
    const [exp] = await expensesOf(db, id);

    const shares = await all(db, `SELECT user_id, owed_cents FROM split_expense_shares WHERE expense_id = ? ORDER BY user_id`, exp!.id);
    expect(shares).toEqual([
      { user_id: ASHA, owed_cents: 1_000_000 },
      { user_id: BEN, owed_cents: 1_000_000 },
      { user_id: ME, owed_cents: 1_000_000 },
    ]);
    expect(await all(db, `SELECT user_id, paid_cents FROM split_expense_payers WHERE expense_id = ?`, exp!.id)).toEqual([
      { user_id: ME, paid_cents: 3_000_000 },
    ]);

    // The API shows it like any other expense, and it is in the balances.
    const got = await call(db, "GET", `/expenses/${exp!.id}`);
    expect(got.data.expense).toMatchObject({ recurringRuleId: id, expenseDate: TODAY, amountCents: 3_000_000 });
    const balances = await call(db, "GET", `/groups/${GROUP}/balances`);
    const mine = (balances.data.members as Row[]).find((b) => b.userId === ME)!;
    expect(mine.balances).toEqual([{ currency: "INR", amountCents: 2_000_000 }]);

    // expense_added to the others, from the rule's creator; none to the creator.
    const notes = await all(db, `SELECT recipient_user_id, type, actor_user_id, expense_id, group_id FROM split_notifications ORDER BY recipient_user_id`);
    expect(notes).toEqual([
      { recipient_user_id: ASHA, type: "expense_added", actor_user_id: ME, expense_id: exp!.id, group_id: GROUP },
      { recipient_user_id: BEN, type: "expense_added", actor_user_id: ME, expense_id: exp!.id, group_id: GROUP },
    ]);
  });

  it("publishes the live event when the worker's env is passed", async () => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db);
    const published: Row[] = [];
    const hub = { idFromName: (u: string) => u, get: (u: string) => ({ publish: async (e: Row) => void published.push({ to: u, ...e }) }) };
    await runRecurring(db, at(TODAY), { PLATFORM_DB: db, REALTIME_HUB: hub } as never);
    const [exp] = await expensesOf(db, id);
    expect(published.map((p) => p.to).sort()).toEqual([ASHA, BEN, ME]);
    expect(published[0]).toMatchObject({ type: "expense.added", groupId: GROUP, id: exp!.id, by: ME });
  });

  it("a monthly rule for the 31st lands on the last day and returns to the 31st", async () => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db, { nextRunDate: "2027-01-31" });
    const days = ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"];
    for (const day of days) await runRecurring(db, at(day));
    expect((await expensesOf(db, id)).map((e) => e.expense_date)).toEqual(days);
    expect(await rule(db, id)).toMatchObject({ next_run_date: "2027-06-30", anchor_day: 31 });
  });

  it("a date someone picks becomes the day the rule aims for", async () => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db, { nextRunDate: "2027-01-31" });
    await runRecurring(db, at("2027-01-31"));
    expect(await rule(db, id)).toMatchObject({ next_run_date: "2027-02-28", anchor_day: 31 });
    expect((await call(db, "PATCH", `/recurring/${id}`, { nextRunDate: "2027-02-15" })).status).toBe(200);
    expect(await rule(db, id)).toMatchObject({ next_run_date: "2027-02-15", anchor_day: null });
    await runRecurring(db, at("2027-02-15"));
    expect(await rule(db, id)).toMatchObject({ next_run_date: "2027-03-15", anchor_day: 15 });
  });

  it("leaves alone a rule that is paused or not due yet", async () => {
    const db = d1();
    await seedGroup(db);
    const paused = await seedRule(db, { active: 0 });
    const later = await seedRule(db, { nextRunDate: "2026-12-24" });
    expect(await runRecurring(db, at(TODAY))).toEqual({ due: 0, created: 0, skipped: 0, paused: 0, failed: 0 });
    expect(await expensesOf(db, paused)).toHaveLength(0);
    expect(await rule(db, later)).toMatchObject({ next_run_date: "2026-12-24" });
  });

  it("drops a tag for an event that was deleted instead of stopping", async () => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db, { template: { ...RENT, eventId: "evt_gone" } });
    expect(await runRecurring(db, at(TODAY))).toMatchObject({ created: 1, paused: 0 });
    expect((await expensesOf(db, id))[0]).toMatchObject({ event_id: null });
  });
});

describe("once per date", () => {
  it("a second run the same day adds nothing", async () => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db, { cadence: "weekly" });
    await runRecurring(db, at(TODAY));
    expect(await runRecurring(db, at(TODAY))).toEqual({ due: 0, created: 0, skipped: 0, paused: 0, failed: 0 });
    expect(await expensesOf(db, id)).toHaveLength(1);
    expect(await all(db, `SELECT id FROM split_notifications`)).toHaveLength(2);
    // And a week later, exactly one more.
    await runRecurring(db, at("2026-12-30"));
    await runRecurring(db, at("2026-12-30"));
    expect((await expensesOf(db, id)).map((e) => e.expense_date)).toEqual([TODAY, "2026-12-30"]);
  });

  it("a run that saved the expense but never moved the rule only moves it the next time", async () => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db, { cadence: "weekly" });
    await runRecurring(db, at(TODAY));
    // As if the worker died between the two writes.
    await db.prepare(`UPDATE split_recurring_rules SET next_run_date = ? WHERE id = ?`).bind(TODAY, id).run();
    expect(await runRecurring(db, at(TODAY))).toEqual({ due: 1, created: 0, skipped: 1, paused: 0, failed: 0 });
    expect(await expensesOf(db, id)).toHaveLength(1);
    expect(await rule(db, id)).toMatchObject({ next_run_date: "2026-12-30" });
  });

  it("the database refuses a second expense for one rule and date, deleted or not", async () => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db);
    await runRecurring(db, at(TODAY));
    const [exp] = await expensesOf(db, id);
    const copy = `INSERT INTO split_expenses (id, org_id, group_id, description, amount_cents, paid_by_user_id, expense_date, recurring_rule_id, created_by)
                  VALUES ('exp_copy', ?, ?, 'Rent', 1, ?, ?, ?, ?)`;
    await expect(db.prepare(copy).bind(ORG_UUID, GROUP, ME, TODAY, id, ME).run()).rejects.toThrow(/UNIQUE/);
    // An expense someone deleted is not added back.
    expect((await call(db, "DELETE", `/expenses/${exp!.id}`)).status).toBe(200);
    await db.prepare(`UPDATE split_recurring_rules SET next_run_date = ? WHERE id = ?`).bind(TODAY, id).run();
    expect(await runRecurring(db, at(TODAY))).toMatchObject({ created: 0, skipped: 1 });
    expect(await all(db, `SELECT id FROM split_expenses`)).toHaveLength(1);
    // Expenses with no rule are not held to it.
    for (const i of [1, 2]) {
      await db
        .prepare(`INSERT INTO split_expenses (id, org_id, description, amount_cents, paid_by_user_id, expense_date, created_by) VALUES (?, ?, 'x', 1, ?, ?, ?)`)
        .bind(`exp_free_${i}`, ORG_UUID, ME, TODAY, ME)
        .run();
    }
  });

  it("a repeat can't be moved onto a date the rule already has", async () => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db, { cadence: "weekly" });
    await runRecurring(db, at(TODAY));
    await runRecurring(db, at("2026-12-30"));
    const [, second] = await expensesOf(db, id);
    const clash = await call(db, "PATCH", `/expenses/${second!.id}`, { expenseDate: TODAY });
    expect(clash.status).toBe(422);
    expect((await call(db, "PATCH", `/expenses/${second!.id}`, { expenseDate: "2026-12-31" })).status).toBe(200);
  });
});

describe("the expense that started the rule is its first run", () => {
  it("the app links it, and the job only moves the date", async () => {
    const db = d1();
    await seedGroup(db);
    const first = await call(db, "POST", "/expenses", { ...RENT, expenseDate: TODAY });
    expect(first.status).toBe(201);
    const made = await call(db, "POST", "/recurring", {
      groupId: GROUP,
      description: "Rent",
      cadence: "monthly",
      nextRunDate: TODAY,
      expenseTemplate: { ...RENT, expenseDate: TODAY },
      firstExpenseId: first.data.expense.id,
    });
    expect(made.status).toBe(201);
    const id = made.data.rule.id as string;
    expect((await expensesOf(db, id)).map((e) => e.id)).toEqual([first.data.expense.id]);
    // Even after the first expense is edited beyond recognition.
    await call(db, "PATCH", `/expenses/${first.data.expense.id}`, { description: "Rent (Dec)", amountCents: 3_100_000 });

    expect(await runRecurring(db, at(TODAY))).toEqual({ due: 1, created: 0, skipped: 1, paused: 0, failed: 0 });
    expect(await all(db, `SELECT id FROM split_expenses`)).toHaveLength(1);
    expect(await rule(db, id)).toMatchObject({ next_run_date: "2027-01-23" });
    // A month on, the template's own amount, on the new date.
    await runRecurring(db, at("2027-01-23"));
    const both = await expensesOf(db, id);
    expect(both.map((e) => [e.expense_date, e.amount_cents])).toEqual([
      [TODAY, 3_100_000],
      ["2027-01-23", 3_000_000],
    ]);
  });

  it("someone else's expense, or one from another rule, is not taken as the first", async () => {
    const db = d1();
    await seedGroup(db);
    const theirs = await call(db, "POST", "/expenses", { ...RENT, expenseDate: TODAY }, ASHA);
    const made = await call(db, "POST", "/recurring", {
      groupId: GROUP,
      description: "Rent",
      cadence: "monthly",
      nextRunDate: TODAY,
      expenseTemplate: RENT,
      firstExpenseId: theirs.data.expense.id,
    });
    expect(made.status).toBe(201);
    expect(await expensesOf(db, made.data.rule.id)).toHaveLength(0);
  });

  it("a rule from before AU-2, with nothing linked, finds its first expense and links it", async () => {
    const db = d1();
    await seedGroup(db);
    const first = await call(db, "POST", "/expenses", { ...RENT, expenseDate: TODAY });
    const made = await call(db, "POST", "/recurring", { groupId: GROUP, description: "Rent", cadence: "weekly", nextRunDate: TODAY, expenseTemplate: RENT });
    const id = made.data.rule.id as string;
    expect(await expensesOf(db, id)).toHaveLength(0);

    expect(await runRecurring(db, at(TODAY))).toEqual({ due: 1, created: 0, skipped: 1, paused: 0, failed: 0 });
    expect((await expensesOf(db, id)).map((e) => e.id)).toEqual([first.data.expense.id]);
    expect(await all(db, `SELECT id FROM split_expenses`)).toHaveLength(1);
    expect(await rule(db, id)).toMatchObject({ next_run_date: "2026-12-30" });
  });

  it("an unlinked first expense that was edited is still found, by when it was saved", async () => {
    const db = d1();
    await seedGroup(db);
    const first = await call(db, "POST", "/expenses", { ...RENT, expenseDate: TODAY });
    const made = await call(db, "POST", "/recurring", { groupId: GROUP, description: "Rent", cadence: "weekly", nextRunDate: TODAY, expenseTemplate: RENT });
    await call(db, "PATCH", `/expenses/${first.data.expense.id}`, { description: "Rent, December", amountCents: 2_900_000 });
    expect(await runRecurring(db, at(TODAY))).toMatchObject({ created: 0, skipped: 1 });
    expect((await expensesOf(db, made.data.rule.id)).map((e) => e.id)).toEqual([first.data.expense.id]);
  });

  it("an unrelated expense on the same day does not stand in for the rule's", async () => {
    const db = d1();
    await seedGroup(db);
    // Same person, group and day, but a different expense saved long before the rule.
    await db
      .prepare(
        `INSERT INTO split_expenses (id, org_id, group_id, description, currency, amount_cents, paid_by_user_id, expense_date, created_by, created_at)
         VALUES ('exp_other', ?, ?, 'Groceries', 'INR', 45000, ?, ?, ?, '2025-06-01T10:00:00.000Z')`,
      )
      .bind(ORG_UUID, GROUP, ME, TODAY, ME)
      .run();
    const id = await seedRule(db);
    expect(await runRecurring(db, at(TODAY))).toMatchObject({ created: 1, skipped: 0 });
    expect(await expensesOf(db, id)).toHaveLength(1);
    expect((await all(db, `SELECT recurring_rule_id FROM split_expenses WHERE id = 'exp_other'`))[0]).toEqual({ recurring_rule_id: null });
  });
});

describe("no backfill", () => {
  it("a monthly rule three months overdue adds one expense, on its most recent date", async () => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db, { nextRunDate: "2026-09-10" });
    expect(await runRecurring(db, at(TODAY))).toEqual({ due: 1, created: 1, skipped: 0, paused: 0, failed: 0 });
    expect((await expensesOf(db, id)).map((e) => e.expense_date)).toEqual(["2026-12-10"]);
    expect(await rule(db, id)).toMatchObject({ next_run_date: "2027-01-10" });
    expect(await runRecurring(db, at("2026-12-24"))).toMatchObject({ due: 0, created: 0 });
  });

  it("a weekly rule a year behind adds one, and its next date is in the future", async () => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db, { cadence: "weekly", nextRunDate: "2025-12-24" });
    await runRecurring(db, at(TODAY));
    expect((await expensesOf(db, id)).map((e) => e.expense_date)).toEqual([TODAY]);
    expect(await rule(db, id)).toMatchObject({ next_run_date: "2026-12-30" });
  });

  it("an overdue rule whose first expense covers an older date still adds the latest one", async () => {
    const db = d1();
    await seedGroup(db);
    const first = await call(db, "POST", "/expenses", { ...RENT, expenseDate: "2026-10-23" });
    const made = await call(db, "POST", "/recurring", {
      groupId: GROUP,
      description: "Rent",
      cadence: "monthly",
      nextRunDate: "2026-10-23",
      expenseTemplate: RENT,
      firstExpenseId: first.data.expense.id,
    });
    await runRecurring(db, at(TODAY));
    expect((await expensesOf(db, made.data.rule.id)).map((e) => e.expense_date)).toEqual(["2026-10-23", "2026-12-23"]);
  });
});

describe("a rule that can't run is paused and its creator told", () => {
  const paused = async (db: D1Database, id: string) => {
    expect(await rule(db, id)).toMatchObject({ active: 0, next_run_date: TODAY });
    expect(await expensesOf(db, id)).toHaveLength(0);
    const notes = await all(db, `SELECT recipient_user_id, type, title, body, actor_user_id, actor_name FROM split_notifications`);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ recipient_user_id: ME, type: "reminder", actor_user_id: "spliteco", actor_name: "SplitEco" });
    expect(notes[0]!.title).toBe("“Rent” has stopped repeating");
    return notes[0]!.body as string;
  };

  it("its group is archived", async () => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db);
    await db.prepare(`UPDATE split_groups SET archived_at = '2026-12-01T00:00:00.000Z' WHERE id = ?`).bind(GROUP).run();
    expect(await runRecurring(db, at(TODAY))).toEqual({ due: 1, created: 0, skipped: 0, paused: 1, failed: 0 });
    expect(await paused(db, id)).toBe("“Flat” is archived. It is paused: you can turn it back on in Account → Recurring expenses.");
    // Not retried, and not told again.
    expect(await runRecurring(db, at("2026-12-24"))).toMatchObject({ due: 0, paused: 0 });
    expect(await all(db, `SELECT id FROM split_notifications`)).toHaveLength(1);
  });

  it("its group is gone", async () => {
    const db = d1();
    const id = await seedRule(db);
    expect(await runRecurring(db, at(TODAY))).toMatchObject({ paused: 1, created: 0 });
    expect(await paused(db, id)).toMatch(/^Its group no longer exists\./);
  });

  it("someone it is split with has left the group", async () => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db);
    await db.prepare(`DELETE FROM split_group_members WHERE group_id = ? AND user_id = ?`).bind(GROUP, BEN).run();
    expect(await runRecurring(db, at(TODAY))).toMatchObject({ paused: 1, created: 0 });
    expect(await paused(db, id)).toMatch(/^Someone it is split with is no longer in “Flat”\./);
  });

  it("the person who pays has left, or its creator has", async () => {
    const db = d1();
    await seedGroup(db);
    const payer = await seedRule(db, { template: { ...RENT, paidByUserId: undefined, payers: [{ userId: "usr_gone", paidCents: 3_000_000 }] } });
    const creator = await seedRule(db, { createdBy: "usr_left", template: { ...RENT, description: "Wifi" } });
    expect(await runRecurring(db, at(TODAY))).toMatchObject({ due: 2, paused: 2, created: 0 });
    expect(await rule(db, payer)).toMatchObject({ active: 0 });
    expect(await rule(db, creator)).toMatchObject({ active: 0 });
    const toCreator = await all(db, `SELECT body FROM split_notifications WHERE recipient_user_id = 'usr_left'`);
    expect(toCreator[0]!.body).toMatch(/^You are no longer in “Flat”\./);
  });

  it("its template can't be read, or no longer makes a valid expense", async () => {
    const db = d1();
    await seedGroup(db);
    const broken = await seedRule(db, { template: "{not json" });
    const invalid = await seedRule(db, { template: { ...RENT, splitMethod: "exact", participants: [{ userId: ME, value: 1 }] } });
    expect(await runRecurring(db, at(TODAY))).toMatchObject({ due: 2, paused: 2, created: 0, failed: 0 });
    expect(await rule(db, broken)).toMatchObject({ active: 0 });
    expect(await rule(db, invalid)).toMatchObject({ active: 0 });
    expect(await all(db, `SELECT id FROM split_expenses`)).toHaveLength(0);
  });

  it("turned back on once it can run, it adds the expense", async () => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db);
    await db.prepare(`UPDATE split_groups SET archived_at = '2026-12-01T00:00:00.000Z' WHERE id = ?`).bind(GROUP).run();
    await runRecurring(db, at(TODAY));
    await db.prepare(`UPDATE split_groups SET archived_at = NULL WHERE id = ?`).bind(GROUP).run();
    expect((await call(db, "PATCH", `/recurring/${id}`, { active: true })).status).toBe(200);
    expect(await runRecurring(db, at("2026-12-26"))).toMatchObject({ created: 1 });
    expect((await expensesOf(db, id)).map((e) => e.expense_date)).toEqual([TODAY]);
  });

  it("one rule that can't run does not stop the others", async () => {
    const db = d1();
    await seedGroup(db);
    const bad = await seedRule(db, { groupId: "grp_nowhere" });
    const good = await seedRule(db, { template: { ...RENT, description: "Wifi", amountCents: 90_000 } });
    expect(await runRecurring(db, at(TODAY))).toEqual({ due: 2, created: 1, skipped: 0, paused: 1, failed: 0 });
    expect(await rule(db, bad)).toMatchObject({ active: 0 });
    expect(await expensesOf(db, good)).toHaveLength(1);
  });
});

describe("around the job", () => {
  it("a rule with no group, between friends, runs without a membership check", async () => {
    const db = d1();
    const id = await seedRule(db, { groupId: null, template: { ...RENT, groupId: null } });
    expect(await runRecurring(db, at(TODAY))).toMatchObject({ created: 1, paused: 0 });
    expect((await expensesOf(db, id))[0]).toMatchObject({ group_id: null, expense_date: TODAY });
  });

  it("runDaily runs it, logs one line, and a failure in it is logged, not thrown", async () => {
    const db = d1();
    await seedGroup(db);
    const id = await seedRule(db);
    const logged: Row[] = [];
    const errors: Row[] = [];
    const keep = { log: console.log, error: console.error };
    const parse = (into: Row[]) => (line: unknown) => {
      try {
        into.push(JSON.parse(String(line)) as Row);
      } catch {
        /* not one of the job's lines */
      }
    };
    console.log = parse(logged);
    console.error = parse(errors);
    try {
      await runDaily({ PLATFORM_DB: db } as never, at(TODAY));
      expect(await expensesOf(db, id)).toHaveLength(1);
      expect(logged.find((l) => l.job === "recurring.run")).toMatchObject({ due: 1, created: 1, skipped: 0, paused: 0, failed: 0 });
      expect(logged.find((l) => l.job === "bills.sweep")).toBeTruthy();

      // Before migration 410 has run: the step fails as a whole, adds nothing, and the bills step still ran.
      const old = d1({ upTo: "400_opensplit_bill_limits" });
      await seedGroup(old);
      const stale = await seedRule(old);
      logged.length = 0;
      await expect(runDaily({ PLATFORM_DB: old } as never, at(TODAY))).resolves.toBeUndefined();
      expect(await all(old, `SELECT id FROM split_expenses`)).toHaveLength(0);
      expect(await rule(old, stale)).toMatchObject({ next_run_date: TODAY, active: 1 });
      expect(errors.find((l) => l.job === "recurring.run")).toMatchObject({ failed: true });
      expect(logged.find((l) => l.job === "bills.sweep")).toBeTruthy();
      expect(logged.find((l) => l.job === "recurring.run")).toBeUndefined();
    } finally {
      console.log = keep.log;
      console.error = keep.error;
    }
  });

  it("the app keeps working before migration 410: rules are made and edited without the new column", async () => {
    const db = d1({ upTo: "400_opensplit_bill_limits" });
    await seedGroup(db);
    const first = await call(db, "POST", "/expenses", { ...RENT, expenseDate: TODAY });
    expect(first.status).toBe(201);
    const made = await call(db, "POST", "/recurring", {
      groupId: GROUP,
      description: "Rent",
      cadence: "monthly",
      nextRunDate: TODAY,
      expenseTemplate: RENT,
      firstExpenseId: first.data.expense.id,
    });
    expect(made.status).toBe(201);
    expect((await call(db, "PATCH", `/recurring/${made.data.rule.id}`, { nextRunDate: "2027-01-05" })).status).toBe(200);
    expect(await rule(db, made.data.rule.id)).toMatchObject({ next_run_date: "2027-01-05" });
  });

  it("deleting your account removes your rules", async () => {
    const db = d1();
    await seedGroup(db);
    const mine = await seedRule(db);
    const theirs = await seedRule(db, { createdBy: ASHA });
    expect((await call(db, "POST", "/account/forget")).status).toBe(200);
    expect(await all(db, `SELECT id FROM split_recurring_rules`)).toEqual([{ id: theirs }]);
    expect(mine).not.toBe(theirs);
  });
});
