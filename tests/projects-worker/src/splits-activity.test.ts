/**
 * GET /splits/activity (OL-18): what each row carries, whose payment it is, and
 * whose comments you see. Runs on in-memory SQLite with the real migrations.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { handleSplitsRoute } from "../../../apps/projects-worker/src/splits/router.js";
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

/** Just enough of D1 for the splits router: prepare/bind/all/first/run and batch. */
function d1(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  for (const m of ["010_identity_core", "200_opensplit_ledger", "210_opensplit_friends", "220_opensplit_settlement_comments", "230_opensplit_expense_history", "240_opensplit_payment_handles", "270_identity_user_avatar", "280_opensplit_notifications", "290_opensplit_bills", "300_opensplit_events", "310_opensplit_push", "320_opensplit_person_invites", "330_opensplit_idempotency", "350_opensplit_open_splits", "360_opensplit_expense_source", "370_opensplit_native_push", "380_opensplit_phone_numbers"]) {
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

function env(db: D1Database) {
  return {
    PLATFORM_DB: db,
    MEMBERSHIP_WORKER: {
      fetch: async () => Response.json({ data: { memberships: [{ orgId: ORG_UUID, role: "owner" }] } }),
    },
  } as never;
}

async function call(db: D1Database, method: string, path: string, body?: unknown) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${ORG}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": "me@example.com" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    env(db),
    "req_test",
    { subjectId: ME, subjectType: "user" },
  );
  const json = (await res.json()) as { data?: Record<string, unknown>; error?: { code: string } };
  return { status: res.status, data: json.data as any, error: json.error }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const OTHER_ORG = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const T = "2026-12-20T10:00:00.000Z";

async function insert(db: D1Database, table: string, row: Record<string, unknown>) {
  const cols = Object.keys(row);
  await db
    .prepare(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`)
    .bind(...Object.values(row))
    .run();
}

let n = 0;
const group = (db: D1Database, id: string, org: string, members: string[], archived: string | null = null) =>
  insert(db, "split_groups", { id, org_id: org, name: `Group ${id}`, invite_code: `CODE${++n}`, created_by: members[0], archived_at: archived }).then(async () => {
    for (const u of members)
      await insert(db, "split_group_members", { id: `m${++n}`, org_id: org, group_id: id, user_id: u, display_name: u === ME ? "Alex Roy" : u === "usr_ben" ? "Ben Shaw" : "Chitra Nair", joined_at: T });
  });

async function expense(db: D1Database, id: string, org: string, groupId: string | null, by: string, paid: Record<string, number>, owed: Record<string, number>, extra: Record<string, unknown> = {}) {
  await insert(db, "split_expenses", {
    id, org_id: org, group_id: groupId, description: `Expense ${id}`, category: "food", currency: "INR",
    amount_cents: Object.values(paid).reduce((a, b) => a + b, 0), paid_by_user_id: by, expense_date: "2026-12-20", created_by: by, created_at: T, ...extra,
  });
  for (const [u, c] of Object.entries(paid)) await insert(db, "split_expense_payers", { id: `p${++n}`, org_id: org, expense_id: id, user_id: u, paid_cents: c });
  for (const [u, c] of Object.entries(owed)) await insert(db, "split_expense_shares", { id: `s${++n}`, org_id: org, expense_id: id, user_id: u, owed_cents: c });
}

const comment = (db: D1Database, id: string, org: string, expenseId: string) =>
  insert(db, "split_comments", { id, org_id: org, expense_id: expenseId, author_user_id: "usr_ben", author_name: "Ben Shaw", body: `Body ${id}`, created_at: T });

async function activity(db: D1Database): Promise<Row[]> {
  const res = await call(db, "GET", "/activity");
  expect(res.status).toBe(200);
  return res.data.items as Row[];
}
const row = (items: Row[], id: string) => items.find((i) => i["id"] === `act_${id}`);

describe("activity rows carry what they show", () => {
  it("gives an expense its name, category and your balance on it", async () => {
    const db = d1();
    await group(db, "g1", ORG_UUID, [ME, "usr_ben"]);
    await expense(db, "lent", ORG_UUID, "g1", ME, { [ME]: 1000 }, { [ME]: 400, usr_ben: 600 }, { category: "groceries", description: 'The "good" rice' });
    await expense(db, "owed", ORG_UUID, "g1", "usr_ben", { usr_ben: 1000 }, { [ME]: 500, usr_ben: 500 });
    await expense(db, "even", ORG_UUID, null, ME, { [ME]: 300 }, { [ME]: 300 });
    await expense(db, "theirs", ORG_UUID, "g1", "usr_ben", { usr_ben: 200 }, { usr_ben: 200 });
    const items = await activity(db);
    expect(row(items, "lent")).toMatchObject({ expenseTitle: 'The "good" rice', category: "groceries", myNetCents: 600, groupName: "Group g1" });
    expect(row(items, "owed")).toMatchObject({ myNetCents: -500, category: "food" });
    expect(row(items, "even")).toMatchObject({ myNetCents: 0, groupId: null, groupName: null });
    expect(row(items, "theirs")).toMatchObject({ myNetCents: 0 });
  });

  it("counts nothing owed on an open split, as balances do", async () => {
    const db = d1();
    await group(db, "g1", ORG_UUID, [ME, "usr_ben"]);
    await expense(db, "open", ORG_UUID, "g1", "usr_ben", { usr_ben: 1000 }, { [ME]: 500 }, { status: "open" });
    expect(row(await activity(db), "open")).toMatchObject({ myNetCents: 0 });
  });
});

describe("payments", () => {
  it("are the payer's, whoever recorded them", async () => {
    const db = d1();
    await group(db, "g1", ORG_UUID, [ME, "usr_ben"]);
    await insert(db, "split_settlements", { id: "pay1", org_id: ORG_UUID, group_id: "g1", from_user_id: "usr_ben", to_user_id: ME, currency: "INR", amount_cents: 500, settled_at: T, created_by: ME });
    expect(row(await activity(db), "pay1")).toMatchObject({
      actorUserId: "usr_ben", actorName: "Ben Shaw", title: "Ben Shaw paid Alex Roy",
      fromUserId: "usr_ben", fromName: "Ben Shaw", toUserId: ME, toName: "Alex Roy",
    });
  });

  it("name a friend outside every group, and never show a raw id", async () => {
    const db = d1();
    await group(db, "g1", ORG_UUID, [ME]);
    await insert(db, "split_friends", { id: "f1", org_id: ORG_UUID, user_id: "frn_dev", display_name: "Dev Kumar", created_at: T });
    const pay = { org_id: ORG_UUID, group_id: null, from_user_id: ME, currency: "INR", amount_cents: 500, settled_at: T, created_by: ME };
    await insert(db, "split_settlements", { ...pay, id: "pay1", to_user_id: "frn_dev" });
    await insert(db, "split_settlements", { ...pay, id: "pay2", to_user_id: "usr_gone" });
    const items = await activity(db);
    expect(row(items, "pay1")).toMatchObject({ toName: "Dev Kumar" });
    expect(row(items, "pay2")).toMatchObject({ toName: "Someone", title: "Alex Roy paid Someone" });
  });
});

describe("comments", () => {
  it("name their expense and group", async () => {
    const db = d1();
    await group(db, "g1", ORG_UUID, [ME, "usr_ben"]);
    await expense(db, "e1", ORG_UUID, "g1", ME, { [ME]: 100 }, { usr_ben: 100 });
    await comment(db, "c1", ORG_UUID, "e1");
    expect(row(await activity(db), "c1")).toMatchObject({ kind: "comment", expenseTitle: "Expense e1", category: "food", groupId: "g1", groupName: "Group g1", subtitle: "Body c1", amountCents: null });
  });

  it("show in a group in someone else's account that you are in, and in no other", async () => {
    const db = d1();
    await group(db, "joined", OTHER_ORG, ["usr_ben", ME]);
    await group(db, "stranger", OTHER_ORG, ["usr_ben", "usr_c"]);
    await group(db, "archived", OTHER_ORG, ["usr_ben", ME], T);
    for (const g of ["joined", "stranger", "archived"]) {
      await expense(db, `e_${g}`, OTHER_ORG, g, "usr_ben", { usr_ben: 100 }, { usr_ben: 100 });
      await comment(db, `c_${g}`, OTHER_ORG, `e_${g}`);
    }
    // One with no group at all, between two other people.
    await expense(db, "e_private", OTHER_ORG, null, "usr_ben", { usr_ben: 100 }, { usr_c: 100 });
    await comment(db, "c_private", OTHER_ORG, "e_private");
    const items = await activity(db);
    expect(items.map((i) => i["id"]).sort()).toEqual(["act_c_joined", "act_e_joined"]);
  });

  it("stop when you leave the group, and with a deleted expense", async () => {
    const db = d1();
    await group(db, "g1", OTHER_ORG, ["usr_ben", ME]);
    await group(db, "mine", ORG_UUID, ["usr_ben"]);
    await expense(db, "e1", OTHER_ORG, "g1", "usr_ben", { usr_ben: 100 }, { usr_ben: 100 });
    await expense(db, "gone", OTHER_ORG, "g1", "usr_ben", { usr_ben: 100 }, { usr_ben: 100 }, { deleted_at: T });
    await expense(db, "e2", ORG_UUID, "mine", "usr_ben", { usr_ben: 100 }, { usr_ben: 100 });
    await comment(db, "c1", OTHER_ORG, "e1");
    await comment(db, "c_gone", OTHER_ORG, "gone");
    await comment(db, "c2", ORG_UUID, "e2");
    const seen = async () => (await activity(db)).filter((i) => i["kind"] === "comment").map((i) => i["id"]);
    expect(await seen()).toEqual(["act_c1"]);
    await db.prepare(`DELETE FROM split_group_members WHERE group_id = 'g1' AND user_id = ?`).bind(ME).run();
    expect(await seen()).toEqual([]);
  });
});
