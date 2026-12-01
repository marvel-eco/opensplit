/**
 * OpenSplit route tests for the Personal space, run
 * against a real in-memory SQLite database with the real migrations applied
 * (node:sqlite behind a tiny D1-shaped shim).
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
  for (const m of ["200_opensplit_ledger", "210_opensplit_friends", "220_opensplit_settlement_comments", "230_opensplit_expense_history", "240_opensplit_payment_handles", "300_opensplit_events", "350_opensplit_open_splits", "360_opensplit_expense_source"]) {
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


const solo = (db: D1Database, groupId: string, description = "Coffee") =>
  call(db, "POST", "/expenses", {
    groupId,
    description,
    amountCents: 450,
    currency: "INR",
    splitMethod: "equal",
    paidByUserId: ME,
    participants: [{ userId: ME }],
  });

describe("OpenSplit: Personal space", () => {
  it("gets or creates one Personal group per person", async () => {
    const db = d1();
    const a = await call(db, "POST", "/personal");
    expect([200, 201]).toContain(a.status);
    expect(a.data.group.type).toBe("personal");
    expect(a.data.group.name).toBe("Personal");
    expect(a.data.group.members).toHaveLength(1);
    const b = await call(db, "POST", "/personal");
    expect(b.data.group.id).toBe(a.data.group.id);
    const list = await call(db, "GET", "/groups");
    expect(list.data.groups.filter((g: { type: string }) => g.type === "personal")).toHaveLength(1);
  });

  it("never takes other members and never moves a balance", async () => {
    const db = d1();
    const p = (await call(db, "POST", "/personal")).data.group;
    expect((await call(db, "POST", `/groups/${p.id}/members`, { displayName: "Priya" })).status).toBe(409);
    expect((await call(db, "POST", `/groups/${p.id}/invite-code`)).status).toBe(409);
    expect((await solo(db, p.id)).status).toBe(201);
    const bal = await call(db, "GET", "/balances");
    const nonzero = (bal.data.overallBalances ?? []).filter((x: { amountCents: number }) => x.amountCents !== 0);
    expect(nonzero).toHaveLength(0);
  });

  it("moves an expense from Personal into a group, only with that group's people", async () => {
    const db = d1();
    const p = (await call(db, "POST", "/personal")).data.group;
    const flat = (await call(db, "POST", "/groups", { name: "Flat 4B", members: [{ displayName: "Priya" }] })).data.group;
    const priya = flat.members.find((m: { displayName: string }) => m.displayName === "Priya").userId;
    const e = (await solo(db, p.id, "Groceries")).data.expense;

    const moved = await call(db, "PATCH", `/expenses/${e.id}`, { groupId: flat.id, participants: [{ userId: ME }, { userId: priya }] });
    expect(moved.status).toBe(200);
    expect(moved.data.expense.groupId).toBe(flat.id);
    expect(moved.data.expense.shares).toHaveLength(2);

    // Back to Personal with Priya still on it: refused.
    const back = await call(db, "PATCH", `/expenses/${e.id}`, { groupId: p.id });
    expect(back.status).toBe(422);
    const ok = await call(db, "PATCH", `/expenses/${e.id}`, { groupId: p.id, participants: [{ userId: ME }] });
    expect(ok.data.expense.groupId).toBe(p.id);
  });
});
