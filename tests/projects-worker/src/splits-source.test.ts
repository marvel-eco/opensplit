/**
 * HB-5 route tests for partner-posted expenses (source / sourceRef), run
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
  for (const m of ["200_opensplit_ledger", "210_opensplit_friends", "220_opensplit_settlement_comments", "230_opensplit_expense_history", "240_opensplit_payment_handles", "290_opensplit_bills", "300_opensplit_events", "340_opensplit_bills_r2", "350_opensplit_open_splits", "360_opensplit_expense_source"]) {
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

const PARTNER = {
  "x-actor-delegation-id": "dlg_00000000000000000000000000000001",
  "x-actor-scopes": "splits.read,splits.write,splits.apps",
  "x-actor-partner-client": "cookpool",
};
const ASSISTANT = {
  "x-actor-delegation-id": "dlg_00000000000000000000000000000002",
  "x-actor-scopes": "splits.read,splits.write",
};

async function call(db: D1Database, method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${ORG}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": "me@example.com", ...extra },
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
  const expense = (headers: Record<string, string>, extra: Record<string, unknown> = {}) =>
    call(
      db,
      "POST",
      "/expenses",
      {
        groupId: group.id,
        description: "Sunday cook",
        amountCents: 2000,
        currency: "INR",
        splitMethod: "itemized",
        paidByUserId: ME,
        participants: [
          { userId: ME, items: [{ label: "Paneer", amountCents: 1200 }] },
          { userId: priya, items: [{ label: "Rice", amountCents: 800 }] },
        ],
        ...extra,
      },
      headers,
    );
  return { db, group, expense };
}

describe("HB-5: expense source", () => {
  it("stamps a partner's expense with its client id and sourceRef, finalized, ignoring a body source", async () => {
    const { db, expense } = await setup();
    const res = await expense(PARTNER, { source: "evil", sourceRef: "cook_42" });
    expect(res.status).toBe(201);
    expect(res.data.expense).toMatchObject({ source: "cookpool", sourceRef: "cook_42", status: "finalized" });
    const got = await call(db, "GET", `/expenses/${res.data.expense.id}`);
    expect(got.data.expense).toMatchObject({ source: "cookpool", sourceRef: "cook_42" });
  });

  it("ignores source and sourceRef from a person or an assistant", async () => {
    const { expense } = await setup();
    const person = await expense({}, { source: "cookpool", sourceRef: "x" });
    expect(person.data.expense).toMatchObject({ source: null, sourceRef: null });
    const assistant = await expense(ASSISTANT, { source: "cookpool", sourceRef: "x" });
    expect(assistant.status).toBe(201);
    expect(assistant.data.expense).toMatchObject({ source: null, sourceRef: null });
    // A partner-client header without a delegation id is not a partner.
    const forged = await expense({ "x-actor-partner-client": "cookpool" });
    expect(forged.data.expense.source).toBeNull();
  });

  it("refuses status open from a partner on create and on edit; a person still can", async () => {
    const { db, expense } = await setup();
    const open = await expense(PARTNER, { status: "open" });
    expect(open.status).toBe(400);
    expect(open.error?.code).toBe("validation_failed");

    const posted = await expense(PARTNER, { sourceRef: "cook_1" });
    const reopen = await call(db, "PATCH", `/expenses/${posted.data.expense.id}`, { status: "open" }, PARTNER);
    expect(reopen.status).toBe(400);

    const mine = await expense({}, { status: "open" });
    expect(mine.status).toBe(201);
    expect(mine.data.expense.status).toBe("open");
  });

  it("filters group and all-expense lists by ?source=", async () => {
    const { db, group, expense } = await setup();
    const p = await expense(PARTNER, { sourceRef: "cook_1" });
    await expense({});
    const inGroup = await call(db, "GET", `/expenses?groupId=${group.id}&source=cookpool`);
    expect(inGroup.data.expenses.map((e: { id: string }) => e.id)).toEqual([p.data.expense.id]);
    const all = await call(db, "GET", `/expenses?source=cookpool`);
    expect(all.data.expenses.map((e: { id: string }) => e.id)).toEqual([p.data.expense.id]);
    const none = await call(db, "GET", `/expenses?source=tripeco`);
    expect(none.data.expenses).toEqual([]);
    const unfiltered = await call(db, "GET", `/expenses?groupId=${group.id}`);
    expect(unfiltered.data.expenses).toHaveLength(2);
  });

  it("keeps source and sourceRef through a person's edit and records updatedBy", async () => {
    const { db, expense } = await setup();
    const p = await expense(PARTNER, { sourceRef: "cook_7" });
    const id = p.data.expense.id;
    const edited = await call(db, "PATCH", `/expenses/${id}`, { description: "Sunday cook (fixed)", sourceRef: "hijack" });
    expect(edited.status).toBe(200);
    expect(edited.data.expense).toMatchObject({
      description: "Sunday cook (fixed)",
      source: "cookpool",
      sourceRef: "cook_7",
      updatedBy: ME,
    });

    // The partner's own edit and delete work like anyone's; it keeps the source.
    const partnerEdit = await call(db, "PATCH", `/expenses/${id}`, { notes: "2 extra eggs", sourceRef: "cook_7b" }, PARTNER);
    expect(partnerEdit.status).toBe(200);
    expect(partnerEdit.data.expense).toMatchObject({ source: "cookpool", sourceRef: "cook_7b", status: "finalized" });
    const del = await call(db, "DELETE", `/expenses/${id}`, undefined, PARTNER);
    expect(del.status).toBeLessThan(300);
  });
});

describe("partner app recording a payment", () => {
  it("records a payment the person is part of, and refuses one between two other people", async () => {
    const { db, group } = await setup();
    const priya = group.members.find((m: { displayName: string }) => m.displayName === "Priya").userId;

    const mine = await call(
      db,
      "POST",
      "/settlements",
      { groupId: group.id, fromUserId: priya, toUserId: ME, amountCents: 800, currency: "INR", paymentMethod: "upi" },
      PARTNER,
    );
    expect(mine.status).toBe(201);
    expect(mine.data.settlement).toMatchObject({ fromUserId: priya, toUserId: ME, amountCents: 800, paymentMethod: "upi" });

    const others = await call(
      db,
      "POST",
      "/settlements",
      { groupId: group.id, fromUserId: priya, toUserId: "usr_someone_else", amountCents: 500, currency: "INR" },
      PARTNER,
    );
    expect(others.status).toBe(403);
    expect(others.error?.code).toBe("forbidden");
  });
});
