/**
 * OpenSplit route tests for group events, run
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

async function setup() {
  const db = d1();
  const created = await call(db, "POST", "/groups", { name: "Flat 4B", members: [{ displayName: "Priya" }] });
  const group = created.data.group;
  const priya = group.members.find((m: { displayName: string }) => m.displayName === "Priya").userId;
  const expense = (description: string, extra: Record<string, unknown> = {}) =>
    call(db, "POST", "/expenses", {
      groupId: group.id,
      description,
      amountCents: 2000,
      currency: "INR",
      splitMethod: "equal",
      paidByUserId: ME,
      participants: [{ userId: ME }, { userId: priya }],
      ...extra,
    });
  return { db, group, expense };
}

describe("OpenSplit: group events", () => {
  it("creates an event, tags expenses on create and edit, and counts them", async () => {
    const { db, group, expense } = await setup();
    const ev = await call(db, "POST", `/groups/${group.id}/events`, { name: "Sam's party", emoji: "🎉", startDate: "2026-11-27" });
    expect(ev.status).toBe(201);
    const eventId = ev.data.event.id;

    const a = await expense("Cake", { eventId });
    expect(a.status).toBe(201);
    expect(a.data.expense.eventId).toBe(eventId);

    const b = await expense("Groceries");
    expect(b.data.expense.eventId).toBeNull();
    const tagged = await call(db, "PATCH", `/expenses/${b.data.expense.id}`, { eventId });
    expect(tagged.data.expense.eventId).toBe(eventId);

    const list = await call(db, "GET", `/groups/${group.id}/events`);
    expect(list.data.events).toHaveLength(1);
    expect(list.data.events[0].expenseCount).toBe(2);

    const byEvent = await call(db, "GET", `/expenses?eventId=${eventId}`);
    expect(byEvent.data.expenses.map((e: { description: string }) => e.description).sort()).toEqual(["Cake", "Groceries"]);

    const untag = await call(db, "PATCH", `/expenses/${b.data.expense.id}`, { eventId: null });
    expect(untag.data.expense.eventId).toBeNull();
  });

  it("rejects an event from another group and bad dates", async () => {
    const { db, group, expense } = await setup();
    const other = await call(db, "POST", "/groups", { name: "Other" });
    const ev = await call(db, "POST", `/groups/${other.data.group.id}/events`, { name: "Elsewhere" });
    const res = await expense("Cake", { eventId: ev.data.event.id });
    expect(res.status).toBe(422);

    const bad = await call(db, "POST", `/groups/${group.id}/events`, { name: "X", startDate: "2026-11-27", endDate: "2026-11-01" });
    expect(bad.status).toBe(422);
    const noName = await call(db, "POST", `/groups/${group.id}/events`, { name: " " });
    expect(noName.status).toBe(422);
  });

  it("renames an event, and deleting it keeps its expenses", async () => {
    const { db, group, expense } = await setup();
    const ev = await call(db, "POST", `/groups/${group.id}/events`, { name: "Party" });
    const eventId = ev.data.event.id;
    const a = await expense("Cake", { eventId });

    const renamed = await call(db, "PATCH", `/events/${eventId}`, { name: "Sam's birthday party", endDate: "2099-01-01" });
    expect(renamed.data.event.name).toBe("Sam's birthday party");

    const del = await call(db, "DELETE", `/events/${eventId}`);
    expect(del.status).toBe(200);
    const kept = await call(db, "GET", `/expenses/${a.data.expense.id}`);
    expect(kept.status).toBe(200);
    expect(kept.data.expense.eventId).toBeNull();
    expect((await call(db, "GET", `/groups/${group.id}/events`)).data.events).toHaveLength(0);
  });
});
