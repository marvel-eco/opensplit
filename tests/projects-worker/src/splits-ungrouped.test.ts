/**
 * Splits without a group (epic ungrouped-splits, UG-2): each person in one sees
 * it in their own org, and nobody else does. Runs on in-memory SQLite with
 * every real migration.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "../../../packages/db/src/manifest.js";
import { handleSplitsRoute } from "../../../apps/projects-worker/src/splits/router.js";
import { overallDebts } from "../../../apps/projects-worker/src/splits/nudges.js";
import { publishWrite } from "../../../apps/projects-worker/src/realtime/publish.js";
import { orgPublicId } from "../../../apps/projects-worker/src/ids.js";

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

type Row = Record<string, unknown>;
const migrations = join(process.cwd(), "../../packages/db/src/migrations");
const schema = manifest.migrations.map((m) => readFileSync(join(migrations, m.path), "utf8"));

let sqlite: SqliteDb;
function d1(): D1Database {
  sqlite = new DatabaseSync(":memory:");
  for (const sql of schema) sqlite.exec(sql);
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

// Four people, each in an org of their own. Chitra is a friend of the others and in no split.
const id = (n: number) => `usr_${String(n).padStart(32, "0")}`;
const NILA = id(1);
const ASHA = id(2);
const BEN = id(3);
const CHITRA = id(4);
const ORG: Record<string, string> = Object.fromEntries(
  [NILA, ASHA, BEN, CHITRA].map((u, i) => [u, `${i + 1}0000000-0000-4000-8000-000000000000`]),
);
const NAMES: Record<string, string> = { [NILA]: "Nila Menon", [ASHA]: "Asha Rao", [BEN]: "Ben Shaw", [CHITRA]: "Chitra Nair" };

function env(db: D1Database, user: string) {
  return {
    PLATFORM_DB: db,
    MEMBERSHIP_WORKER: { fetch: async () => Response.json({ data: { memberships: [{ orgId: ORG[user], role: "owner" }] } }) },
  } as never;
}

async function call(db: D1Database, user: string, method: string, path: string, body?: unknown) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${orgPublicId(ORG[user]!)}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": `${user}@example.com` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    env(db, user),
    "req_test",
    { subjectId: user, subjectType: "user" },
  );
  const text = await res.text();
  let json: { data?: unknown; error?: { code: string } } = {};
  try {
    json = JSON.parse(text) as typeof json;
  } catch {
    // CSV
  }
  return { status: res.status, text, data: json.data as any, error: json.error }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const people = (...ids: string[]) => ids.map((userId) => ({ userId }));

/** Nila paid ₹1,350 for lunch with Asha and Ben, no group. */
async function lunch(db: D1Database): Promise<string> {
  const res = await call(db, NILA, "POST", "/expenses", {
    groupId: null, description: "Sunday lunch", category: "food", currency: "INR", amountCents: 135000,
    splitMethod: "equal", paidByUserId: NILA, participants: people(NILA, ASHA, BEN), expenseDate: "2026-12-20",
  });
  expect(res.status).toBe(201);
  return res.data.expense.id as string;
}

async function world(): Promise<D1Database> {
  const db = d1();
  for (const u of [NILA, ASHA, BEN, CHITRA]) {
    const h = u.slice(4);
    sqlite
      .prepare(`INSERT INTO identity_users (id, email, email_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(`${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`, `${u}@example.com`, `${u}@example.com`, NAMES[u]!, "2026-01-01", "2026-01-01");
  }
  // Nila knows everyone; Chitra is her friend too.
  for (const u of [ASHA, BEN, CHITRA]) {
    sqlite
      .prepare(`INSERT INTO split_friends (id, org_id, user_id, display_name, email, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(`fnd_${u}`, ORG[NILA]!, u, NAMES[u]!, `${NAMES[u]!.split(" ")[0]!.toLowerCase()}@private.example`, "#123456", "2026-01-01");
  }
  return db;
}

const friend = (data: any, u: string) => (data.friends as Row[]).find((f) => f["userId"] === u) as any; // eslint-disable-line @typescript-eslint/no-explicit-any

describe("everyone in a split without a group sees it", () => {
  it("shows it in the list, on its own page, in balances, activity, insights and export", async () => {
    const db = await world();
    const exp = await lunch(db);
    for (const u of [ASHA, BEN]) {
      const list = await call(db, u, "GET", "/expenses");
      expect(list.data.expenses.map((e: Row) => e["id"])).toEqual([exp]);
      expect((await call(db, u, "GET", `/expenses/${exp}`)).data.expense.description).toBe("Sunday lunch");
      expect((await call(db, u, "GET", `/expenses/${exp}/history`)).status).toBe(200);
      expect((await call(db, u, "GET", `/expenses/${exp}/comments`)).status).toBe(200);
      expect((await call(db, u, "GET", `/expenses/${exp}/receipt`)).status).toBe(200);
      const bal = await call(db, u, "GET", "/balances");
      expect(bal.data.overallBalances).toEqual([{ currency: "INR", amountCents: -45000 }]);
      expect(friend(bal.data, NILA)).toMatchObject({ displayName: "Nila Menon", netBalances: [{ currency: "INR", amountCents: -45000 }] });
      const act = (await call(db, u, "GET", "/activity")).data.items[0];
      expect(act).toMatchObject({ expenseId: exp, groupId: null, actorName: "Nila Menon", myNetCents: -45000 });
      const ins = await call(db, u, "GET", "/insights?range=All&currency=INR");
      expect(ins.data.insights).toMatchObject({ totalCents: 45000, count: 1, hasPersonal: false });
      expect((await call(db, u, "GET", "/expenses?category=food&mine=1")).data.expenses).toHaveLength(1);
      expect((await call(db, u, "GET", "/export?format=csv")).text).toContain("Sunday lunch");
    }
    const nila = await call(db, NILA, "GET", "/balances");
    expect(nila.data.overallBalances).toEqual([{ currency: "INR", amountCents: 90000 }]);
    expect(friend(nila.data, ASHA).netBalances).toEqual([{ currency: "INR", amountCents: 45000 }]);
  });

  it("names the others in it, never by id, and gives away no address", async () => {
    const db = await world();
    await lunch(db);
    const bal = await call(db, ASHA, "GET", "/balances");
    expect(friend(bal.data, BEN)).toMatchObject({ displayName: "Ben Shaw", email: null, netBalances: [], sharedGroupIds: [] });
    expect(JSON.stringify(bal.data)).not.toContain("private.example");
    // Someone with no account: the name Nila gave them.
    const { data } = await call(db, NILA, "POST", "/friends", { displayName: "Dev", email: "dev@private.example" });
    const dev = data.friend.userId as string;
    await call(db, NILA, "POST", "/expenses", {
      description: "Cab", currency: "INR", amountCents: 900, splitMethod: "equal", paidByUserId: NILA, participants: people(NILA, ASHA, dev),
    });
    const after = await call(db, ASHA, "GET", "/balances");
    expect(friend(after.data, dev)).toMatchObject({ displayName: "Dev", email: null });
    expect(JSON.stringify(after.data)).not.toContain("private.example");
  });

  it("shows splits that were there before, with no backfill", async () => {
    const db = await world();
    sqlite
      .prepare(
        `INSERT INTO split_expenses (id, org_id, group_id, description, category, currency, amount_cents, paid_by_user_id, expense_date, created_by, created_at)
         VALUES ('exp_old', ?, NULL, 'Old taxi', 'transport', 'INR', 600, ?, '2025-02-01', ?, '2025-02-01T10:00:00.000Z')`,
      )
      .run(ORG[BEN]!, BEN, BEN);
    sqlite.prepare(`INSERT INTO split_expense_payers (id, org_id, expense_id, user_id, paid_cents) VALUES ('p1', ?, 'exp_old', ?, 600)`).run(ORG[BEN]!, BEN);
    for (const [k, u] of [["s1", BEN], ["s2", ASHA]] as const)
      sqlite.prepare(`INSERT INTO split_expense_shares (id, org_id, expense_id, user_id, owed_cents) VALUES (?, ?, 'exp_old', ?, 300)`).run(k, ORG[BEN]!, u);
    expect((await call(db, ASHA, "GET", "/expenses")).data.expenses.map((e: Row) => e["id"])).toEqual(["exp_old"]);
    expect((await call(db, NILA, "GET", "/expenses")).data.expenses).toEqual([]);
  });

  it("lets anyone in it change, comment on, delete and restore it", async () => {
    const db = await world();
    const exp = await lunch(db);
    const up = await call(db, ASHA, "PATCH", `/expenses/${exp}`, { description: "Late lunch" });
    expect(up.data.expense).toMatchObject({ description: "Late lunch", updatedBy: ASHA, groupId: null });
    expect((await call(db, BEN, "POST", `/expenses/${exp}/comments`, { body: "Thanks!" })).status).toBe(201);
    const seen = await call(db, NILA, "GET", `/expenses/${exp}/comments`);
    expect(seen.data.comments).toMatchObject([{ body: "Thanks!", authorUserId: BEN }]);
    expect((await call(db, ASHA, "GET", "/activity")).data.items.some((i: Row) => i["kind"] === "comment")).toBe(true);
    expect((await call(db, BEN, "DELETE", `/expenses/${exp}`)).status).toBe(200);
    expect((await call(db, NILA, "GET", "/expenses")).data.expenses).toEqual([]);
    expect((await call(db, BEN, "DELETE", `/expenses/${exp}?restore=1`)).status).toBe(200);
    expect((await call(db, NILA, "GET", "/expenses")).data.expenses).toHaveLength(1);
  });

  it("takes it away from someone taken out of it", async () => {
    const db = await world();
    const exp = await lunch(db);
    await call(db, NILA, "PATCH", `/expenses/${exp}`, { participants: people(NILA, ASHA), splitMethod: "equal", amountCents: 135000 });
    expect((await call(db, BEN, "GET", "/expenses")).data.expenses).toEqual([]);
    expect((await call(db, BEN, "GET", `/expenses/${exp}`)).status).toBe(404);
  });
});

describe("nobody else sees it", () => {
  it("answers 404 to a friend of everyone in it, from every route", async () => {
    const db = await world();
    const exp = await lunch(db);
    const pay = (await call(db, ASHA, "POST", "/settlements", { fromUserId: ASHA, toUserId: NILA, amountCents: 100, currency: "INR" })).data.settlement.id as string;
    for (const [method, path, body] of [
      ["GET", `/expenses/${exp}`],
      ["PATCH", `/expenses/${exp}`, { description: "Mine now" }],
      ["DELETE", `/expenses/${exp}`],
      ["DELETE", `/expenses/${exp}?restore=1`],
      ["GET", `/expenses/${exp}/receipt`],
      ["POST", `/expenses/${exp}/comments`, { body: "Hi" }],
      ["POST", `/expenses/${exp}/nudge`],
      ["DELETE", `/settlements/${pay}`],
      ["POST", `/settlements/${pay}/comments`, { body: "Hi" }],
    ] as const) {
      expect([path, (await call(db, CHITRA, method, path, body)).status]).toEqual([path, 404]);
    }
    for (const path of ["/expenses", `/expenses?friendId=${NILA}`, "/expenses?category=food", "/settlements", "/activity", "/balances", "/insights?range=All&currency=INR", "/export", `/expenses/${exp}/comments`, `/expenses/${exp}/history`, `/settlements/${pay}/comments`, "/payment-handles"]) {
      const res = await call(db, CHITRA, "GET", path);
      expect([path, /lunch|Nila|Asha|Ben Shaw/i.test(res.text), res.text.includes(pay)]).toEqual([path, false, false]);
    }
    expect((await call(db, NILA, "GET", `/expenses/${exp}`)).data.expense.description).toBe("Sunday lunch");
  });

  it("keeps an expense with only yourself in it, and Personal, to yourself", async () => {
    const db = await world();
    await call(db, NILA, "POST", "/expenses", { description: "My book", currency: "INR", amountCents: 500, splitMethod: "equal", participants: people(NILA) });
    for (const u of [ASHA, CHITRA]) expect((await call(db, u, "GET", "/expenses")).data.expenses).toEqual([]);
    expect((await call(db, NILA, "GET", "/insights?range=All&currency=INR")).data.insights.hasPersonal).toBe(true);
  });

  it("can't be used to reach into a group", async () => {
    const db = await world();
    const exp = await lunch(db);
    const g = (await call(db, NILA, "POST", "/groups", { name: "Family", members: [{ displayName: "Nila", userId: NILA }] })).data.group.id as string;
    expect((await call(db, ASHA, "PATCH", `/expenses/${exp}`, { groupId: g })).status).toBe(404);
    expect((await call(db, ASHA, "GET", `/groups/${g}`)).status).toBe(404);
  });
});

describe("payments without a group", () => {
  it("show to both people and settle the same balance on both phones", async () => {
    const db = await world();
    await lunch(db);
    const res = await call(db, ASHA, "POST", "/settlements", { fromUserId: ASHA, toUserId: NILA, amountCents: 45000, currency: "INR", paymentMethod: "upi" });
    const pay = res.data.settlement.id as string;
    expect((await call(db, NILA, "GET", "/settlements")).data.settlements.map((s: Row) => s["id"])).toEqual([pay]);
    expect((await call(db, NILA, "GET", "/balances")).data.overallBalances).toEqual([{ currency: "INR", amountCents: 45000 }]);
    expect((await call(db, ASHA, "GET", "/balances")).data.overallBalances).toEqual([]);
    expect((await call(db, NILA, "GET", "/activity")).data.items.find((i: Row) => i["kind"] === "settlement")).toMatchObject({ fromName: "Asha Rao", toName: "Nila Menon" });
    expect((await call(db, BEN, "GET", "/settlements")).data.settlements).toEqual([]);
    // Either of them can take it back.
    expect((await call(db, NILA, "DELETE", `/settlements/${pay}`)).status).toBe(200);
    expect((await call(db, ASHA, "GET", "/balances")).data.overallBalances).toEqual([{ currency: "INR", amountCents: -45000 }]);
  });

  it("recorded by somebody else about two others stay with whoever wrote them", async () => {
    const db = await world();
    const pay = (await call(db, CHITRA, "POST", "/settlements", { fromUserId: ASHA, toUserId: BEN, amountCents: 999900, currency: "INR" })).data.settlement.id as string;
    for (const u of [ASHA, BEN]) {
      expect((await call(db, u, "GET", "/settlements")).data.settlements).toEqual([]);
      expect((await call(db, u, "GET", "/balances")).data.overallBalances).toEqual([]);
      expect((await call(db, u, "DELETE", `/settlements/${pay}`)).status).toBe(404);
    }
  });
});

describe("a person's page", () => {
  it("lists what the two of you share, in a group or not, and nothing you aren't in", async () => {
    const db = await world();
    const exp = await lunch(db);
    const g = (
      await call(db, NILA, "POST", "/groups", { name: "Goa", members: [{ displayName: "Asha", userId: ASHA }, { displayName: "Ben", userId: BEN }] })
    ).data.group.id as string;
    const add = async (description: string, by: string, who: string[]) =>
      (await call(db, NILA, "POST", "/expenses", { groupId: g, description, currency: "INR", amountCents: 600, splitMethod: "equal", paidByUserId: by, participants: people(...who) })).data.expense.id as string;
    const both = await add("Scooter", NILA, [NILA, ASHA]);
    const theirs = await add("Their dinner", BEN, [BEN, NILA]);
    const ids = async (u: string, f: string) => ((await call(db, u, "GET", `/expenses?friendId=${f}`)).data.expenses as Row[]).map((e) => e["id"]).sort();
    expect(await ids(ASHA, NILA)).toEqual([exp, both].sort());
    expect(await ids(NILA, ASHA)).toEqual([exp, both].sort());
    expect(await ids(ASHA, BEN)).toEqual([exp]);
    expect(await ids(BEN, NILA)).toEqual([exp, theirs].sort());
  });

  it("offers their UPI ID and a reminder", async () => {
    const db = await world();
    await lunch(db);
    await call(db, NILA, "PUT", `/payment-handles/${NILA}`, { upiId: "nila@samplebank" });
    expect((await call(db, ASHA, "GET", "/payment-handles")).data.handles).toMatchObject([{ userId: NILA, upiId: "nila@samplebank" }]);
    expect((await call(db, ASHA, "POST", "/reminders", { toUserId: BEN, amountCents: 100, currency: "INR" })).data.sent).toBe(true);
    expect((await call(db, CHITRA, "POST", "/reminders", { toUserId: BEN, amountCents: 100, currency: "INR" })).status).toBe(403);
  });
});

describe("what runs behind the scenes", () => {
  it("nudges work from the same balances as Home", async () => {
    const db = await world();
    await lunch(db);
    await call(db, BEN, "POST", "/settlements", { fromUserId: BEN, toUserId: NILA, amountCents: 5000, currency: "INR" });
    const debts = await overallDebts(db, [NILA, ASHA, BEN, CHITRA].map((userId) => ({ userId, orgUuid: ORG[userId]! })), new Date("2030-01-01"));
    expect(debts.get(ASHA)).toMatchObject({ owes: [{ currency: "INR", amountCents: 45000 }], toUserIds: [NILA] });
    expect(debts.get(BEN)!.owes).toEqual([{ currency: "INR", amountCents: 40000 }]);
    expect(debts.get(NILA)!.owes).toEqual([]);
    expect(debts.get(CHITRA)!.owes).toEqual([]);
  });

  it("tells everyone in it about a comment and a payment taken back", async () => {
    const db = await world();
    const exp = await lunch(db);
    const pay = (await call(db, ASHA, "POST", "/settlements", { fromUserId: ASHA, toUserId: NILA, amountCents: 100, currency: "INR" })).data.settlement.id as string;
    const told: string[] = [];
    const hub = { idFromName: (n: string) => n, get: (n: string) => ({ publish: async () => told.push(n) }) };
    const log = console.log;
    console.log = () => undefined;
    try {
      await publishWrite({ REALTIME_HUB: hub } as never, db, "POST", `/expenses/${exp}/comments`, Response.json({ data: { comment: {} } }), BEN);
      expect(told.sort()).toEqual([NILA, ASHA, BEN].sort());
      told.length = 0;
      await publishWrite({ REALTIME_HUB: hub } as never, db, "DELETE", `/settlements/${pay}`, Response.json({ data: { deleted: true } }), ASHA);
      expect(told.sort()).toEqual([NILA, ASHA].sort());
    } finally {
      console.log = log;
    }
  });

  it("finds a person's splits by index, without reading every expense or payment", async () => {
    await world();
    const plan = (sql: string, ...args: unknown[]) => (sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args) as Row[]).map((r) => String(r["detail"])).join("\n");
    const { ungroupedExpense, ungroupedPayment } = await import("../../../apps/projects-worker/src/splits/ungrouped.js");
    const e = plan(`SELECT * FROM split_expenses WHERE (org_id = ? OR ${ungroupedExpense("?")}) AND deleted_at IS NULL`, "o", ASHA, ASHA);
    expect(e).toContain("idx_split_expense_shares_user");
    expect(e).not.toMatch(/SCAN split_/);
    const s = plan(`SELECT * FROM split_settlements WHERE (org_id = ? OR ${ungroupedPayment("?")}) AND deleted_at IS NULL`, "o", ASHA, ASHA);
    expect(s).toContain("idx_split_settlements_to");
    expect(s).not.toMatch(/SCAN split_/);
  });
});
