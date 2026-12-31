/**
 * A split sent twice is saved once (epic instant-save, SV-1), and balances
 * carry what an app needs to work out the new ones itself. Runs on in-memory
 * SQLite with every real migration.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { OrgBalancesResponse } from "@saas/contracts/splits";
import { manifest } from "../../../packages/db/src/manifest.js";
import { computeExpenseSplit, simplifyDebts } from "../../../apps/projects-worker/src/splits/math.js";
import { handleSplitsRoute, saveRecurringExpense } from "../../../apps/projects-worker/src/splits/router.js";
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

const ORG = "10000000-0000-4000-8000-000000000000";
const OTHER_ORG = "20000000-0000-4000-8000-000000000000";
const NILA = `usr_${"1".padStart(32, "0")}`;
const ASHA = `usr_${"2".padStart(32, "0")}`;
const BEN = `usr_${"3".padStart(32, "0")}`;
const orgOf = (user: string) => (user === NILA ? ORG : OTHER_ORG);

async function call(db: D1Database, user: string, method: string, path: string, body?: unknown, key?: string) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${orgPublicId(orgOf(user))}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    {
      PLATFORM_DB: db,
      MEMBERSHIP_WORKER: { fetch: async () => Response.json({ data: { memberships: [{ orgId: orgOf(user), role: "owner" }] } }) },
    } as never,
    "req_test",
    { subjectId: user, subjectType: "user" },
  );
  const json = (await res.json()) as { data?: unknown; error?: { code: string; message: string } };
  return { status: res.status, data: json.data as any, error: json.error }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const ID = "exp_00112233445566778899";
const lunch = (over: Row = {}) => ({
  id: ID, groupId: null, description: "Lunch", currency: "INR", amountCents: 1000, splitMethod: "equal", paidByUserId: NILA,
  participants: [NILA, ASHA, BEN].map((userId) => ({ userId })), ...over,
});
const count = (table: string) => Number((sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as Row)["n"]);

describe("an expense with the app's own id", () => {
  it("is stored under it, and sending it again gives back the stored one", async () => {
    const db = d1();
    const first = await call(db, NILA, "POST", "/expenses", lunch(), "save-key-0001");
    expect([first.status, first.data.expense.id]).toEqual([201, ID]);
    const told = count("split_notifications");
    expect(told).toBeGreaterThan(0);
    // A month later the key is long forgotten; the split has been renamed meanwhile.
    sqlite.prepare("DELETE FROM split_idempotency").run();
    await call(db, NILA, "PATCH", `/expenses/${ID}`, { description: "Late lunch" });
    const toldAfterEdit = count("split_notifications");
    const again = await call(db, NILA, "POST", "/expenses", lunch(), "save-key-0002");
    expect([again.status, again.data.expense.id, again.data.expense.description]).toEqual([200, ID, "Late lunch"]);
    expect(again.data.expense.shares).toHaveLength(3);
    expect([count("split_expenses"), count("split_expense_shares"), count("split_notifications")]).toEqual([1, 3, toldAfterEdit]);
  });

  it("says so when it was deleted meanwhile, and doesn't bring it back", async () => {
    const db = d1();
    await call(db, NILA, "POST", "/expenses", lunch());
    await call(db, NILA, "DELETE", `/expenses/${ID}`);
    const again = await call(db, NILA, "POST", "/expenses", lunch());
    expect(again.status).toBe(200);
    expect(again.data.expense.deletedAt).toEqual(expect.any(String));
    expect((await call(db, NILA, "GET", "/expenses")).data.expenses).toEqual([]);
  });

  it("is saved once when both copies arrive together", async () => {
    const db = d1();
    const both = await Promise.all([call(db, NILA, "POST", "/expenses", lunch()), call(db, NILA, "POST", "/expenses", lunch())]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(count("split_expenses")).toBe(1);
  });

  it("says nothing about somebody else's expense", async () => {
    const db = d1();
    await call(db, NILA, "POST", "/expenses", lunch({ description: "Secret", participants: [{ userId: NILA }] }));
    const res = await call(db, ASHA, "POST", "/expenses", lunch({ paidByUserId: ASHA }));
    expect([res.status, res.error!.code]).toEqual([409, "conflict"]);
    expect(JSON.stringify(res)).not.toMatch(/Secret|usr_/);
    expect(count("split_expenses")).toBe(1);
  });

  it.each(["", "exp_", "exp_XYZ", "exp_0011223344556677889", "grp_00112233445566778899", `exp_${"a".repeat(33)}`, "exp_AABBCCDDEEFF00112233", 7])("refuses the id %p", async (id) => {
    const db = d1();
    expect((await call(db, NILA, "POST", "/expenses", lunch({ id }))).status).toBe(422);
    expect(count("split_expenses")).toBe(0);
  });

  it("is optional", async () => {
    const db = d1();
    const res = await call(db, NILA, "POST", "/expenses", lunch({ id: undefined }));
    expect(res.status).toBe(201);
    expect(res.data.expense.id).toMatch(/^exp_[0-9a-f]{20}$/);
  });

  it("is not passed on to the expenses a repeating rule adds", async () => {
    const db = d1();
    await call(db, NILA, "POST", "/expenses", lunch());
    const rule = { id: "rec_1", createdBy: NILA };
    const next = await saveRecurringExpense(db, ORG, rule, lunch() as never, "2027-01-20");
    expect(next.ok && next.expense.id !== ID).toBe(true);
    expect(count("split_expenses")).toBe(2);
  });
});

describe("a receipt photo", () => {
  it("sent twice with one key is stored once", async () => {
    const db = d1();
    const bill = {
      image: "data:image/jpeg;base64,/9j/4AAQ",
      scan: { kind: "receipt", merchant: "Cafe", currency: "INR", totalCents: 100, items: [{ name: "Tea", amountCents: 100 }] },
    };
    const a = await call(db, NILA, "POST", "/bills", bill, "photo-key-0001");
    expect(a.error).toBeUndefined();
    const b = await call(db, NILA, "POST", "/bills", bill, "photo-key-0001");
    expect(b.data.bill.id).toBe(a.data.bill.id);
    expect(count("split_bills")).toBe(1);
  });
});

describe("balances carry each person's net", () => {
  it("from which an app gets the server's next answer before the server has the split", async () => {
    const db = d1();
    await call(db, NILA, "POST", "/expenses", lunch({ id: undefined }));
    await call(db, NILA, "POST", "/expenses", lunch({ id: undefined, paidByUserId: ASHA, amountCents: 7777, participants: [NILA, BEN].map((userId) => ({ userId })) }));
    await call(db, NILA, "POST", "/settlements", { fromUserId: BEN, toUserId: ASHA, amountCents: 501, currency: "INR" });
    const before = (await call(db, NILA, "GET", "/balances")).data as OrgBalancesResponse;
    expect(before.nets!.reduce((a, n) => a + n.amountCents, 0)).toBe(0);

    // What an app does while it saves: the server's split rule, then the fewest payments.
    const next = lunch({ id: undefined, paidByUserId: BEN, amountCents: 1001 });
    const split = computeExpenseSplit(next.amountCents, "equal", next.participants, undefined, BEN);
    if (!split.ok) throw new Error("split");
    const nets = new Map(before.nets!.map((n) => [n.userId, n.amountCents] as const));
    for (const p of split.payers) nets.set(p.userId, (nets.get(p.userId) ?? 0) + p.paidCents);
    for (const s of split.shares) nets.set(s.userId, (nets.get(s.userId) ?? 0) - s.owedCents);
    const mine = new Map<string, number>();
    for (const t of simplifyDebts(new Map([["INR", nets]]))) {
      if (t.toUserId === NILA) mine.set(t.fromUserId, t.amountCents);
      if (t.fromUserId === NILA) mine.set(t.toUserId, -t.amountCents);
    }

    await call(db, NILA, "POST", "/expenses", next);
    const after = (await call(db, NILA, "GET", "/balances")).data as OrgBalancesResponse;
    expect(new Map(after.friends.flatMap((f) => f.netBalances.map((b) => [f.userId, b.amountCents] as const)))).toEqual(mine);
    expect(new Map(after.nets!.map((n) => [n.userId, n.amountCents] as const))).toEqual(new Map([...nets].filter(([, c]) => c !== 0)));
  });
});
