/**
 * OpenSplit route tests for group-member removal and standalone friends, run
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
  for (const m of ["200_opensplit_ledger", "210_opensplit_friends", "220_opensplit_settlement_comments", "230_opensplit_expense_history"]) {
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
    batch: async (list: Array<{ run: () => Promise<unknown> }>) => {
      for (const s of list) await s.run();
      return [];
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

describe("OpenSplit: removing group members", () => {
  it("refuses while the member has a balance, then allows it once settled up", async () => {
    const db = d1();
    const created = await call(db, "POST", "/groups", {
      name: "Goa trip",
      type: "trip",
      members: [{ displayName: "Rahul" }],
    });
    expect(created.status).toBe(201);
    const group = created.data.group;
    const rahul = group.members.find((m: { displayName: string }) => m.displayName === "Rahul").userId;

    const exp = await call(db, "POST", "/expenses", {
      groupId: group.id,
      description: "Dinner",
      amountCents: 2000,
      currency: "USD",
      splitMethod: "equal",
      paidByUserId: ME,
      participants: [{ userId: ME }, { userId: rahul }],
    });
    expect(exp.status).toBe(201);

    const blocked = await call(db, "DELETE", `/groups/${group.id}/members/${rahul}`);
    expect(blocked.status).toBe(409);
    expect(blocked.error?.code).toBe("precondition_failed");

    const paid = await call(db, "POST", "/settlements", {
      groupId: group.id,
      fromUserId: rahul,
      toUserId: ME,
      currency: "USD",
      amountCents: 1000,
    });
    expect(paid.status).toBe(201);

    const removed = await call(db, "DELETE", `/groups/${group.id}/members/${rahul}`);
    expect(removed.status).toBe(200);
    expect(removed.data.group.members.map((m: { userId: string }) => m.userId)).not.toContain(rahul);
  });

  it("returns 404 for someone who is not in the group", async () => {
    const db = d1();
    const created = await call(db, "POST", "/groups", { name: "Flat" });
    const res = await call(db, "DELETE", `/groups/${created.data.group.id}/members/usr_nobody`);
    expect(res.status).toBe(404);
  });
});

describe("OpenSplit: standalone friends", () => {
  it("adds a friend, reuses them for the same email, and lists them in balances", async () => {
    const db = d1();
    const a = await call(db, "POST", "/friends", { displayName: "Priya", email: "Priya@Example.com" });
    expect(a.status).toBe(201);
    const b = await call(db, "POST", "/friends", { displayName: "Priya S", email: "priya@example.com" });
    expect(b.data.friend.userId).toBe(a.data.friend.userId);

    const list = await call(db, "GET", "/friends");
    expect(list.data.friends).toHaveLength(1);

    const balances = await call(db, "GET", "/balances");
    const priya = balances.data.friends.find((f: { userId: string }) => f.userId === a.data.friend.userId);
    expect(priya).toMatchObject({ displayName: "Priya", sharedGroupIds: [] });
  });

  it("validates the name and email", async () => {
    const db = d1();
    expect((await call(db, "POST", "/friends", { displayName: "  " })).status).toBe(422);
    expect((await call(db, "POST", "/friends", { displayName: "X", email: "not-an-email" })).status).toBe(422);
  });

  it("splits a 1:1 expense with a friend and refuses removal until settled", async () => {
    const db = d1();
    const friend = (await call(db, "POST", "/friends", { displayName: "Sam" })).data.friend;
    await call(db, "POST", "/expenses", {
      groupId: null,
      description: "Cab",
      amountCents: 900,
      currency: "USD",
      splitMethod: "equal",
      paidByUserId: ME,
      participants: [{ userId: ME }, { userId: friend.userId }],
    });

    const balances = await call(db, "GET", "/balances");
    const sam = balances.data.friends.find((f: { userId: string }) => f.userId === friend.userId);
    expect(sam.netBalances).toEqual([{ currency: "USD", amountCents: 450 }]);

    expect((await call(db, "DELETE", `/friends/${friend.userId}`)).status).toBe(409);
    await call(db, "POST", "/settlements", {
      groupId: null,
      fromUserId: friend.userId,
      toUserId: ME,
      currency: "USD",
      amountCents: 450,
    });
    expect((await call(db, "DELETE", `/friends/${friend.userId}`)).status).toBe(200);
    expect((await call(db, "GET", "/friends")).data.friends).toHaveLength(0);
  });
});

describe("OpenSplit: comments on payments", () => {
  it("adds and lists comments on a payment, and rejects unknown payments and empty bodies", async () => {
    const db = d1();
    const friend = (await call(db, "POST", "/friends", { displayName: "Ana" })).data.friend;
    const pay = await call(db, "POST", "/settlements", {
      groupId: null,
      fromUserId: friend.userId,
      toUserId: ME,
      currency: "USD",
      amountCents: 500,
    });
    const id = pay.data.settlement.id;

    const added = await call(db, "POST", `/settlements/${id}/comments`, { body: "  Thanks for the cash!  " });
    expect(added.status).toBe(201);
    expect(added.data.comment).toMatchObject({ settlementId: id, body: "Thanks for the cash!", authorName: "me" });

    const list = await call(db, "GET", `/settlements/${id}/comments`);
    expect(list.data.comments).toHaveLength(1);

    expect((await call(db, "POST", `/settlements/${id}/comments`, { body: "   " })).status).toBe(422);
    expect((await call(db, "POST", "/settlements/stl_missing/comments", { body: "hi" })).status).toBe(404);
  });
});

describe("OpenSplit: undo a deleted payment", () => {
  it("deletes and restores a payment, and balances follow", async () => {
    const db = d1();
    const f = (await call(db, "POST", "/friends", { displayName: "Lee" })).data.friend;
    await call(db, "POST", "/expenses", {
      groupId: null, description: "Lunch", amountCents: 1000, currency: "USD", splitMethod: "equal",
      paidByUserId: ME, participants: [{ userId: ME }, { userId: f.userId }],
    });
    const pay = (await call(db, "POST", "/settlements", {
      groupId: null, fromUserId: f.userId, toUserId: ME, currency: "USD", amountCents: 500,
    })).data.settlement;
    const owed = async () =>
      (await call(db, "GET", "/balances")).data.friends.find((x: { userId: string }) => x.userId === f.userId).netBalances;

    expect(await owed()).toEqual([]);
    expect((await call(db, "DELETE", `/settlements/${pay.id}`)).status).toBe(200);
    expect(await owed()).toEqual([{ currency: "USD", amountCents: 500 }]);
    expect((await call(db, "DELETE", `/settlements/${pay.id}?restore=1`)).status).toBe(200);
    expect(await owed()).toEqual([]);
    expect((await call(db, "DELETE", "/settlements/stl_missing")).status).toBe(404);
  });
});

describe("OpenSplit: expense edit history", () => {
  it("records who changed which fields, newest first, and skips no-op edits", async () => {
    const db = d1();
    const f = (await call(db, "POST", "/friends", { displayName: "Kim" })).data.friend;
    const exp = (await call(db, "POST", "/expenses", {
      groupId: null, description: "Taxi", amountCents: 2000, currency: "USD", splitMethod: "equal",
      paidByUserId: ME, participants: [{ userId: ME }, { userId: f.userId }],
    })).data.expense;

    expect((await call(db, "PATCH", `/expenses/${exp.id}`, { description: "Taxi" })).status).toBe(200);
    const edited = await call(db, "PATCH", `/expenses/${exp.id}`, { amountCents: 2500, description: "Airport taxi" });
    expect(edited.error).toBeUndefined();
    expect(edited.status).toBe(200);
    await call(db, "PATCH", `/expenses/${exp.id}`, { notes: "receipt in email" });

    const h = (await call(db, "GET", `/expenses/${exp.id}/history`)).data.history;
    expect(h).toHaveLength(2);
    expect(h[0].changes).toEqual([{ field: "notes", from: null, to: "receipt in email" }]);
    expect(h[1].changes).toEqual(
      expect.arrayContaining([
        { field: "description", from: "Taxi", to: "Airport taxi" },
        { field: "amount", from: 2000, to: 2500 },
      ]),
    );
    expect(h[1].actorName).toBe("me");
  });
});
