/**
 * Splitwise import at real-export size (600 expenses), against in-memory
 * SQLite with the real migrations behind a D1-shaped shim that enforces D1's
 * limits: 100 bound parameters per query.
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
  for (const m of ["010_identity_core", "200_opensplit_ledger", "210_opensplit_friends", "220_opensplit_settlement_comments", "230_opensplit_expense_history", "240_opensplit_payment_handles", "280_opensplit_notifications", "290_opensplit_bills", "300_opensplit_events", "310_opensplit_push", "320_opensplit_person_invites", "330_opensplit_idempotency", "350_opensplit_open_splits", "360_opensplit_expense_source"]) {
    sqlite.exec(readFileSync(join(migrations, m, "up.sql"), "utf8"));
  }
  const stmt = (sql: string, args: unknown[] = []) => {
    const params = args.map((a) => (a === undefined ? null : a));
    if (params.length > 100) throw new Error(`D1_ERROR: too many SQL variables (${params.length})`);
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

async function call(db: D1Database, method: string, path: string, body?: unknown, idempotencyKey?: string) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${ORG}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": "me@example.com", ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    env(db),
    "req_test",
    { subjectId: ME, subjectType: "user" },
  );
  const json = (await res.json()) as { data?: Record<string, unknown>; error?: { code: string } };
  return { status: res.status, data: json.data as any, error: json.error }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

function bigCsv(expenses: number): string {
  const lines = ["Date,Description,Category,Cost,Currency,Me,Asha,Ravi", ""];
  for (let i = 0; i < expenses; i++) {
    const day = String((i % 28) + 1).padStart(2, "0");
    // Me paid 30.00, split three ways.
    lines.push(`2026-01-${day},Dinner ${i},Dining out,30.00,USD,20.00,-10.00,-10.00`);
  }
  lines.push("2026-02-01,Asha paid Me,Payment,15.00,USD,-15.00,15.00,0.00");
  return lines.join("\r\n");
}

const KEY = "6b1e0c4e-3f7a-4f0e-9d7a-2a1c5b9e8f10";
const mapping = { Me: { kind: "me" }, Asha: { kind: "new" }, Ravi: { kind: "new" } };

describe("OpenSplit: Splitwise import at export size", () => {
  it("imports 600 expenses, balances match, and a retry with the same key does not import twice", async () => {
    const db = d1();
    const csv = bigCsv(600);

    const first = await call(db, "POST", "/import/splitwise", { csv, groupName: "Flat", mapping }, KEY);
    expect(first.error).toBeUndefined();
    expect(first.status).toBe(201);
    expect(first.data.expensesImported).toBe(600);
    expect(first.data.paymentsImported).toBe(1);
    expect(first.data.balancesMatch).toBe(true);

    const retry = await call(db, "POST", "/import/splitwise", { csv, groupName: "Flat", mapping }, KEY);
    expect(retry.status).toBe(201);
    expect(retry.data.group.id).toBe(first.data.group.id);

    const count = (await db.prepare(`SELECT COUNT(*) AS n FROM split_expenses`).first<{ n: number }>())!;
    expect(count.n).toBe(600);
    const groups = (await db.prepare(`SELECT COUNT(*) AS n FROM split_groups`).first<{ n: number }>())!;
    expect(groups.n).toBe(1);

    // The group's balances read back too (same lookup, now chunked).
    const balances = await call(db, "GET", `/groups/${first.data.group.id}/balances`);
    expect(balances.status).toBe(200);
  });
});
