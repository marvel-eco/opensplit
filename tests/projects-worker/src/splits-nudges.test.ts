/**
 * AU-3: the weekly settle-up nudge, against in-memory SQLite with the real
 * migrations. The daily job nudges a person who owes overall, has owed for 14
 * days and has not paid in that time; once a week; never with Reminders off.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { handleSplitsRoute } from "../../../apps/projects-worker/src/splits/router.js";
import { overallDebts, sendNudges } from "../../../apps/projects-worker/src/splits/nudges.js";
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
type Db = D1Database & { trips: number; exec(sql: string): void };

/**
 * Just enough of D1: prepare/bind/all/first/run and batch. `trips` counts round
 * trips the way D1 does (a batch is one). `membership` also creates the
 * membership tables, which production has and the splits tests usually don't.
 */
function d1(opts: { membership?: boolean } = {}): Db {
  const sqlite = new DatabaseSync(":memory:");
  const names = readdirSync(migrations).filter((n) => n.includes("_opensplit_") || (opts.membership && n === "020_membership_core"));
  for (const m of names.sort()) sqlite.exec(readFileSync(join(migrations, m, "up.sql"), "utf8"));
  const db = { trips: 0, exec: (sql: string) => sqlite.exec(sql) } as Db;
  const stmt = (sql: string, args: unknown[] = []) => {
    const params = args.map((a) => (a === undefined ? null : a));
    const rows = () => sqlite.prepare(sql).all(...params) as Row[];
    return {
      bind: (...next: unknown[]) => stmt(sql, next),
      rows,
      all: async () => {
        db.trips++;
        return { results: rows() };
      },
      first: async () => {
        db.trips++;
        return (sqlite.prepare(sql).get(...params) as Row | undefined) ?? null;
      },
      run: async () => {
        db.trips++;
        const info = sqlite.prepare(sql).run(...params) as { changes?: number | bigint };
        return { success: true, meta: { changes: Number(info.changes ?? 0) } };
      },
    };
  };
  Object.assign(db, {
    prepare: (sql: string) => stmt(sql),
    batch: async (list: Array<{ rows: () => Row[] }>) => {
      db.trips++;
      return list.map((s) => ({ results: s.rows() }));
    },
  });
  return db;
}

const ORG_A = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const ORG_B = "0b0b0b0b-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const ORG_C = "0c0c0c0c-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const ME = "usr_me";
const BOB = "usr_bob";
const CAT = "usr_cat";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-23T21:17:00.000Z");
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
const later = (days: number) => new Date(NOW.getTime() + days * DAY);

/** A request from `as`, whose own org is `org`. */
async function call(db: D1Database, as: string, org: string, method: string, path: string, body?: unknown) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${orgPublicId(org)}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": `${as}@example.com` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    {
      PLATFORM_DB: db,
      MEMBERSHIP_WORKER: { fetch: async () => Response.json({ data: { memberships: [{ orgId: org, role: "owner" }] } }) },
    } as never,
    "req_test",
    { subjectId: as, subjectType: "user" },
  );
  const text = await res.text();
  const json = (text ? JSON.parse(text) : {}) as { data?: Record<string, unknown> };
  if (res.status >= 400) throw new Error(`${method} ${path} → ${res.status} ${text}`);
  return json.data as any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** Opening the Personal space is what ties a person to their org where there is no membership table. */
const home = (db: D1Database, user: string, org: string) => call(db, user, org, "POST", "/personal");

/** A friend with no account, in `user`'s own org. */
const friend = async (db: D1Database, user: string, org: string, displayName: string) =>
  (await call(db, user, org, "POST", "/friends", { displayName })).friend.userId as string;

interface ExpenseOpts {
  paidBy: string;
  cents: number;
  with: string[];
  currency?: string;
  groupId?: string | null;
  /** How long ago it was added. */
  daysAgo?: number;
  status?: "open" | "finalized";
}

/** An expense split equally between `paidBy` and `with`, added `daysAgo` days ago. */
async function expense(db: D1Database, as: string, org: string, o: ExpenseOpts): Promise<string> {
  const e = await call(db, as, org, "POST", "/expenses", {
    groupId: o.groupId ?? null,
    description: "Dinner",
    amountCents: o.cents,
    currency: o.currency ?? "INR",
    splitMethod: "equal",
    paidByUserId: o.paidBy,
    participants: [...new Set([o.paidBy, ...o.with])].map((userId) => ({ userId })),
    ...(o.status ? { status: o.status } : {}),
  });
  const id = e.expense.id as string;
  await db.prepare(`UPDATE split_expenses SET created_at = ? WHERE id = ?`).bind(ago(o.daysAgo ?? 30), id).run();
  return id;
}

const pay = (db: D1Database, as: string, org: string, from: string, to: string, cents: number, daysAgo: number, currency = "INR") =>
  call(db, as, org, "POST", "/settlements", { fromUserId: from, toUserId: to, currency, amountCents: cents, settledAt: ago(daysAgo) });

const nudgesFor = async (db: D1Database, user: string) =>
  (
    await db
      .prepare(`SELECT * FROM split_notifications WHERE recipient_user_id = ? AND actor_user_id = 'spliteco' ORDER BY created_at, id`)
      .bind(user)
      .all<Row>()
  ).results ?? [];

/** Bob, in his own org, owes Asha for a dinner she paid 30 days ago. Returns Asha. */
async function bobOwesAsha(db: D1Database, cents = 100000, o: Partial<ExpenseOpts> = {}): Promise<string> {
  await home(db, BOB, ORG_B);
  const asha = await friend(db, BOB, ORG_B, "Asha");
  await expense(db, BOB, ORG_B, { paidBy: asha, cents: cents * 2, with: [BOB], ...o });
  return asha;
}

describe("AU-3: the weekly settle-up nudge", () => {
  it("sends one notice naming the total and how many people, to someone who owes and last paid 15 days ago", async () => {
    const db = d1();
    await home(db, BOB, ORG_B);
    const [asha, ravi, meera] = [await friend(db, BOB, ORG_B, "Asha"), await friend(db, BOB, ORG_B, "Ravi"), await friend(db, BOB, ORG_B, "Meera")];
    await expense(db, BOB, ORG_B, { paidBy: asha, cents: 220000, with: [BOB] });
    await expense(db, BOB, ORG_B, { paidBy: ravi, cents: 200000, with: [BOB] });
    await expense(db, BOB, ORG_B, { paidBy: meera, cents: 90000, with: [BOB] });
    await pay(db, BOB, ORG_B, BOB, asha, 10000, 15);

    expect(await sendNudges(db, NOW)).toEqual({ checked: 1, nudged: 1, more: false });
    const sent = await nudgesFor(db, BOB);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      type: "reminder",
      title: "You owe 3 people ₹2,450",
      body: "Settle up when you can.",
      actor_user_id: "spliteco",
      actor_name: "SplitEco",
      org_id: ORG_B,
      group_id: null, // so a tap opens Home
      amount_cents: 245000,
      currency: "INR",
      read_at: null,
    });
    // Nobody without an account is ever written to.
    expect((await db.prepare(`SELECT COUNT(*) AS n FROM split_notifications`).first<Row>())!.n).toBe(1);
  });

  it("does not nudge again the next day, or on day 6, and does on day 7", async () => {
    const db = d1();
    await bobOwesAsha(db);
    expect((await sendNudges(db, NOW)).nudged).toBe(1);
    expect(await sendNudges(db, NOW)).toEqual({ checked: 0, nudged: 0, more: false }); // the job run twice
    expect((await sendNudges(db, later(1))).nudged).toBe(0);
    expect((await sendNudges(db, later(6))).nudged).toBe(0);
    // The cron does not fire at the same second every day.
    expect((await sendNudges(db, new Date(later(7).getTime() - 30_000))).nudged).toBe(1);
    expect((await sendNudges(db, later(8))).nudged).toBe(0);
    expect(await nudgesFor(db, BOB)).toHaveLength(2);
  });

  it("leaves someone who paid 3 days ago alone until 14 days have passed", async () => {
    const db = d1();
    const asha = await bobOwesAsha(db);
    await pay(db, BOB, ORG_B, BOB, asha, 5000, 3);
    expect((await sendNudges(db, NOW)).nudged).toBe(0);
    expect((await sendNudges(db, later(10))).nudged).toBe(0);
    expect((await sendNudges(db, later(12))).nudged).toBe(1);
    expect((await nudgesFor(db, BOB))[0]!.title).toBe("You owe Asha ₹950");
  });

  it("waits until a debt is 14 days old, even if the person never paid", async () => {
    const db = d1();
    await bobOwesAsha(db, 100000, { daysAgo: 5 });
    expect(await sendNudges(db, NOW)).toEqual({ checked: 1, nudged: 0, more: false });
    expect((await sendNudges(db, later(8))).nudged).toBe(0);
    expect((await sendNudges(db, later(9))).nudged).toBe(1);
  });

  it("sends nothing to someone who owes nothing: owed money, settled up, or paid in full", async () => {
    const db = d1();
    // Me: owed money by a friend. Bob: paid Asha back in full a month ago.
    await home(db, ME, ORG_A);
    const priya = await friend(db, ME, ORG_A, "Priya");
    await expense(db, ME, ORG_A, { paidBy: ME, cents: 50000, with: [priya] });
    const asha = await bobOwesAsha(db);
    await pay(db, BOB, ORG_B, BOB, asha, 100000, 28);
    expect(await sendNudges(db, NOW)).toEqual({ checked: 0, nudged: 0, more: false });
    expect(await nudgesFor(db, ME)).toHaveLength(0);
    expect(await nudgesFor(db, BOB)).toHaveLength(0);
  });

  it("is turned off by the Reminders switch, and comes back with it", async () => {
    const db = d1();
    await bobOwesAsha(db);
    await call(db, BOB, ORG_B, "PUT", "/notification-preferences", { preferences: { reminder: false } });
    expect(await sendNudges(db, NOW)).toEqual({ checked: 0, nudged: 0, more: false });
    expect(await nudgesFor(db, BOB)).toHaveLength(0);
    // Another type off does not stop it.
    await call(db, BOB, ORG_B, "PUT", "/notification-preferences", { preferences: { reminder: true, expense_added: false } });
    expect((await sendNudges(db, later(1))).nudged).toBe(1);
  });

  it("names the person when there is only one, and keeps the paise", async () => {
    const db = d1();
    await home(db, BOB, ORG_B);
    const asha = await friend(db, BOB, ORG_B, "Asha");
    await expense(db, BOB, ORG_B, { paidBy: asha, cents: 2500, with: [BOB], currency: "USD" });
    await sendNudges(db, NOW);
    expect((await nudgesFor(db, BOB))[0]).toMatchObject({ title: "You owe Asha $12.50", amount_cents: 1250, currency: "USD" });
  });

  it("puts several currencies in one notice, and counts each person once", async () => {
    const db = d1();
    await home(db, BOB, ORG_B);
    const [asha, ravi] = [await friend(db, BOB, ORG_B, "Asha"), await friend(db, BOB, ORG_B, "Ravi")];
    await expense(db, BOB, ORG_B, { paidBy: asha, cents: 400000, with: [BOB] });
    await expense(db, BOB, ORG_B, { paidBy: ravi, cents: 90000, with: [BOB] });
    await expense(db, BOB, ORG_B, { paidBy: asha, cents: 2500, with: [BOB], currency: "USD" });
    await expense(db, BOB, ORG_B, { paidBy: ravi, cents: 6000, with: [BOB], currency: "CHF" });
    expect((await sendNudges(db, NOW)).nudged).toBe(1);
    const sent = await nudgesFor(db, BOB);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ title: "You owe 2 people ₹2,450, 30 CHF and $12.50", amount_cents: null, currency: null });
  });

  it("nudges for a debt in one currency even when the person is owed in another", async () => {
    const db = d1();
    await home(db, BOB, ORG_B);
    const asha = await friend(db, BOB, ORG_B, "Asha");
    await expense(db, BOB, ORG_B, { paidBy: BOB, cents: 900000, with: [asha] }); // Asha owes Bob ₹4,500
    await expense(db, BOB, ORG_B, { paidBy: asha, cents: 4000, with: [BOB], currency: "EUR" }); // Bob owes Asha €20
    expect((await sendNudges(db, NOW)).nudged).toBe(1);
    expect((await nudgesFor(db, BOB))[0]!.title).toBe("You owe Asha €20");
  });

  it("ignores a net debt under 100 minor units, alone or beside a real one", async () => {
    const db = d1();
    await bobOwesAsha(db, 99);
    expect(await sendNudges(db, NOW)).toEqual({ checked: 1, nudged: 0, more: false });

    const other = d1();
    const asha = await bobOwesAsha(other, 100);
    await expense(other, BOB, ORG_B, { paidBy: asha, cents: 198, with: [BOB], currency: "USD" }); // 99 cents
    expect((await sendNudges(other, NOW)).nudged).toBe(1);
    expect((await nudgesFor(other, BOB))[0]).toMatchObject({ title: "You owe Asha ₹1", amount_cents: 100, currency: "INR" });
  });

  it("does not count open splits or deleted expenses", async () => {
    const db = d1();
    await home(db, BOB, ORG_B);
    const asha = await friend(db, BOB, ORG_B, "Asha");
    await expense(db, BOB, ORG_B, { paidBy: asha, cents: 200000, with: [BOB], status: "open" });
    const gone = await expense(db, BOB, ORG_B, { paidBy: asha, cents: 200000, with: [BOB] });
    await call(db, BOB, ORG_B, "DELETE", `/expenses/${gone}`);
    expect(await sendNudges(db, NOW)).toEqual({ checked: 0, nudged: 0, more: false });
    expect(await nudgesFor(db, BOB)).toHaveLength(0);
  });
});

describe("AU-3: the nudge and Home agree", () => {
  /** What Home shows `user`: the totals owed, and the people with a debt to them of 100 or more in a currency. */
  async function homeSays(db: D1Database, user: string, org: string) {
    const b = await call(db, user, org, "GET", "/balances");
    const owes = (b.overallBalances as Array<{ currency: string; amountCents: number }>)
      .filter((x) => x.amountCents <= -100)
      .map((x) => ({ currency: x.currency, amountCents: -x.amountCents }));
    const currencies = new Set(owes.map((o) => o.currency));
    const to = (b.friends as Array<{ userId: string; netBalances: Array<{ currency: string; amountCents: number }> }>)
      .filter((f) => f.netBalances.some((n) => n.amountCents < 0 && currencies.has(n.currency)))
      .map((f) => f.userId);
    // Home's "you owe" line is the same money, added up from the people.
    for (const o of owes) {
      expect((b.youOwe as Array<{ currency: string; amountCents: number }>).find((y) => y.currency === o.currency)?.amountCents).toBe(o.amountCents);
    }
    const byCurrency = (a: { currency: string }, c: { currency: string }) => a.currency.localeCompare(c.currency);
    return { owes: owes.sort(byCurrency), to: to.sort(), byCurrency };
  }

  it("counts the person's own org and the groups they joined elsewhere, and nothing else", async () => {
    const db = d1();
    await home(db, ME, ORG_A);
    await home(db, BOB, ORG_B);
    await home(db, CAT, ORG_C);

    // Bob's own org: he owes Asha in two currencies and is owed by Ravi.
    const [asha, ravi] = [await friend(db, BOB, ORG_B, "Asha"), await friend(db, BOB, ORG_B, "Ravi")];
    await expense(db, BOB, ORG_B, { paidBy: asha, cents: 123400, with: [BOB] });
    await expense(db, BOB, ORG_B, { paidBy: asha, cents: 5000, with: [BOB], currency: "USD" });
    await expense(db, BOB, ORG_B, { paidBy: BOB, cents: 30000, with: [ravi] });
    await pay(db, BOB, ORG_B, BOB, asha, 7700, 20);
    await expense(db, BOB, ORG_B, { paidBy: asha, cents: 80000, with: [BOB], status: "open" });

    // My org: a trip Bob and Cat joined, where both owe me and Bob owes Cat.
    const trip = (await call(db, ME, ORG_A, "POST", "/groups", { name: "Goa", members: [{ displayName: "Dev" }] })).group;
    const dev = trip.members.find((m: { displayName: string }) => m.displayName === "Dev").userId as string;
    await call(db, ME, ORG_A, "POST", `/groups/${trip.id}/members`, { displayName: "Bob", userId: BOB });
    await call(db, ME, ORG_A, "POST", `/groups/${trip.id}/members`, { displayName: "Cat", userId: CAT });
    await expense(db, ME, ORG_A, { groupId: trip.id, paidBy: ME, cents: 900000, with: [BOB, CAT, dev] });
    await expense(db, ME, ORG_A, { groupId: trip.id, paidBy: CAT, cents: 60000, with: [BOB] });
    await expense(db, ME, ORG_A, { groupId: trip.id, paidBy: dev, cents: 9000, with: [BOB, ME], currency: "USD" });

    // A group of mine that Bob is in but that is archived: Home leaves it out for Bob, not for me.
    const old = (await call(db, ME, ORG_A, "POST", "/groups", { name: "Old flat" })).group;
    await call(db, ME, ORG_A, "POST", `/groups/${old.id}/members`, { displayName: "Bob", userId: BOB });
    await expense(db, ME, ORG_A, { groupId: old.id, paidBy: ME, cents: 500000, with: [BOB] });
    await call(db, ME, ORG_A, "DELETE", `/groups/${old.id}`);

    // An expense in my org with Bob and no group: Bob's Home does not show it.
    await expense(db, ME, ORG_A, { paidBy: ME, cents: 70000, with: [BOB] });

    const people = [
      { userId: ME, orgUuid: ORG_A },
      { userId: BOB, orgUuid: ORG_B },
      { userId: CAT, orgUuid: ORG_C },
    ];
    const debts = await overallDebts(db, people, new Date(ago(14)));
    for (const p of people) {
      const shown = await homeSays(db, p.userId, p.orgUuid);
      const debt = debts.get(p.userId)!;
      expect([...debt.owes].sort(shown.byCurrency)).toEqual(shown.owes);
      expect([...debt.toUserIds].sort()).toEqual(shown.to);
    }
    // And the picture is the one intended.
    expect(debts.get(ME)!.owes).toEqual([{ currency: "USD", amountCents: 3000 }]);
    expect(debts.get(BOB)!.owes.map((o) => o.currency).sort()).toEqual(["INR", "USD"]);
    expect(debts.get(CAT)!.owes).toEqual([{ currency: "INR", amountCents: 225000 - 30000 }]);

    expect(await sendNudges(db, NOW)).toEqual({ checked: 3, nudged: 3, more: false });
    const bob = (await nudgesFor(db, BOB))[0]!;
    const shownBob = await homeSays(db, BOB, ORG_B);
    expect(shownBob.to.length).toBeGreaterThan(1);
    expect(bob.title).toMatch(new RegExp(`^You owe ${shownBob.to.length} people `));
    expect(bob.org_id).toBe(ORG_B);
    expect((await nudgesFor(db, CAT))[0]).toMatchObject({ title: "You owe usr_me ₹1,950", org_id: ORG_C });
    expect((await nudgesFor(db, ME))[0]).toMatchObject({ title: "You owe Dev $30", org_id: ORG_A });
  });

  it("uses the person's membership to find their org, before the Personal space", async () => {
    const db = d1({ membership: true });
    // Bob never opened Personal: only his membership says which org is his.
    db.exec(`INSERT INTO membership_organization_members (id, org_id, subject_id) VALUES ('mem_1', '${ORG_B}', '${BOB}')`);
    const asha = await friend(db, BOB, ORG_B, "Asha");
    await expense(db, BOB, ORG_B, { paidBy: asha, cents: 100000, with: [BOB] });
    expect(await sendNudges(db, NOW)).toEqual({ checked: 1, nudged: 1, more: false });
    expect((await nudgesFor(db, BOB))[0]).toMatchObject({ title: "You owe Asha ₹500", org_id: ORG_B });
  });

  it("skips a person whose org it cannot tell", async () => {
    const db = d1();
    const asha = await friend(db, BOB, ORG_B, "Asha"); // no Personal space, no membership table
    await expense(db, BOB, ORG_B, { paidBy: asha, cents: 100000, with: [BOB] });
    expect(await sendNudges(db, NOW)).toEqual({ checked: 0, nudged: 0, more: false });
  });
});

describe("AU-3: what a run costs", () => {
  /** `n` people, each in their own org with a Personal space, each owing a friend ₹500 for 30 days. */
  function seed(db: Db, n: number) {
    const at = ago(30);
    const sql: string[] = [];
    for (let i = 0; i < n; i++) {
      const k = String(i).padStart(4, "0");
      const org = `00000000-0000-4000-8000-00000000${k}`;
      const user = `usr_p${k}`;
      sql.push(
        `INSERT INTO split_groups (id, org_id, name, type, icon, default_currency, simplify_debts, invite_code, created_by, created_at, updated_at)
           VALUES ('grp_personal_${user}', '${org}', 'Personal', 'other', 'other', 'INR', 0, 'inv${k}', '${user}', '${at}', '${at}');
         INSERT INTO split_friends (id, org_id, user_id, display_name, avatar_color, created_at)
           VALUES ('f${k}', '${org}', 'frn_${k}', 'Friend ${k}', '#000', '${at}');
         INSERT INTO split_expenses (id, org_id, group_id, description, currency, amount_cents, paid_by_user_id, expense_date, created_by, created_at, updated_at)
           VALUES ('exp_${k}', '${org}', NULL, 'Dinner', 'INR', 100000, 'frn_${k}', '2026-11-20', '${user}', '${at}', '${at}');
         INSERT INTO split_expense_payers (id, org_id, expense_id, user_id, paid_cents) VALUES ('pay_${k}', '${org}', 'exp_${k}', 'frn_${k}', 100000);
         INSERT INTO split_expense_shares (id, org_id, expense_id, user_id, owed_cents) VALUES ('sha_${k}', '${org}', 'exp_${k}', '${user}', 50000);
         INSERT INTO split_expense_shares (id, org_id, expense_id, user_id, owed_cents) VALUES ('shb_${k}', '${org}', 'exp_${k}', 'frn_${k}', 50000);`,
      );
    }
    db.exec(sql.join("\n"));
  }

  it("takes 500 people a run, the rest on the next, in a bounded number of round trips", async () => {
    const db = d1();
    seed(db, 520);
    db.trips = 0;
    expect(await sendNudges(db, NOW)).toEqual({ checked: 500, nudged: 500, more: true });
    // Two to pick the people (the first fails here: no membership table), then
    // five per 25 people: balances, the mark, names, Reminders switches, the notices.
    expect(db.trips).toBe(2 + 20 * 5);

    // The same day again: only the 20 nobody has looked at yet.
    expect(await sendNudges(db, NOW)).toEqual({ checked: 20, nudged: 20, more: false });
    expect(await sendNudges(db, later(1))).toEqual({ checked: 0, nudged: 0, more: false });
    const perPerson = await db
      .prepare(`SELECT COUNT(*) AS n, COUNT(DISTINCT recipient_user_id) AS people, COUNT(DISTINCT org_id) AS orgs FROM split_notifications`)
      .first<Row>();
    expect(perPerson).toEqual({ n: 520, people: 520, orgs: 520 });
    expect((await nudgesFor(db, "usr_p0007"))[0]!.title).toBe("You owe Friend 0007 ₹500");
  });

  it("gives everyone a turn: people who are looked at and not nudged go to the back", async () => {
    const db = d1();
    seed(db, 510);
    // The first 500 by id owe too little to nudge; the last 10 owe enough.
    db.exec(`UPDATE split_expense_shares SET owed_cents = 50 WHERE user_id < 'usr_p0500' AND user_id LIKE 'usr_p%';
             UPDATE split_expense_shares SET owed_cents = 99950 WHERE user_id < 'frn_0500' AND user_id LIKE 'frn_%'`);
    expect(await sendNudges(db, NOW)).toEqual({ checked: 500, nudged: 0, more: true });
    expect(await sendNudges(db, later(1))).toEqual({ checked: 500, nudged: 10, more: true });
  });
});

describe("AU-3: around the step", () => {
  it("forgets the nudge record with the account", async () => {
    const db = d1();
    await bobOwesAsha(db);
    await sendNudges(db, NOW);
    expect((await db.prepare(`SELECT COUNT(*) AS n FROM split_nudges WHERE user_id = ?`).bind(BOB).first<Row>())!.n).toBe(1);
    await call(db, BOB, ORG_B, "POST", "/account/forget");
    expect((await db.prepare(`SELECT COUNT(*) AS n FROM split_nudges`).first<Row>())!.n).toBe(0);
  });

  it("runs from the daily job with its own log line, and a failure there stops nothing", async () => {
    const lines: string[] = [];
    const errors: string[] = [];
    const [log, error] = [console.log, console.error];
    console.log = (l: unknown) => void lines.push(String(l));
    console.error = (l: unknown) => void errors.push(String(l));
    try {
      const db = d1();
      await bobOwesAsha(db);
      await runDaily({ PLATFORM_DB: db } as never, NOW);
      expect(lines.map((l) => JSON.parse(l)).find((l) => l.job === "nudges.run")).toMatchObject({ checked: 1, nudged: 1, more: false, ms: expect.any(Number) });
      expect(await nudgesFor(db, BOB)).toHaveLength(1);

      // The worker deployed before migration 420: the step fails, loudly, and the job goes on.
      const early = d1();
      early.exec(`DROP TABLE split_nudges`);
      await bobOwesAsha(early);
      await expect(runDaily({ PLATFORM_DB: early } as never, NOW)).resolves.toBeUndefined();
      expect(errors.map((l) => JSON.parse(l)).find((l) => l.job === "nudges.run")).toMatchObject({ failed: true, reason: expect.stringContaining("split_nudges") });
      expect(lines.map((l) => JSON.parse(l)).filter((l) => l.job === "bills.sweep")).toHaveLength(2);
      expect(await nudgesFor(early, BOB)).toHaveLength(0);
    } finally {
      console.log = log;
      console.error = error;
    }
  });
});
