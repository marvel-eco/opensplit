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

describe("OpenSplit: deleting an expense", () => {
  it("answers the deleted expense (not a 404), and restore answers it live again", async () => {
    const db = d1();
    const f = (await call(db, "POST", "/friends", { displayName: "Kim" })).data.friend;
    const exp = (await call(db, "POST", "/expenses", {
      groupId: null, description: "Taxi", amountCents: 2000, currency: "USD", splitMethod: "equal",
      paidByUserId: ME, participants: [{ userId: ME }, { userId: f.userId }],
    })).data.expense;

    // Track reads of the expense row after the soft-delete write: the answer must not depend on one.
    const prepare = db.prepare.bind(db);
    let wrote = false;
    let rereads = 0;
    (db as { prepare: (sql: string) => unknown }).prepare = (sql: string) => {
      if (sql.startsWith("UPDATE split_expenses SET deleted_at")) wrote = true;
      else if (wrote && sql.startsWith("SELECT * FROM split_expenses WHERE id")) rereads++;
      return prepare(sql);
    };

    const del = await call(db, "DELETE", `/expenses/${exp.id}`);
    expect(del.status).toBe(200);
    expect(del.data.expense.id).toBe(exp.id);
    expect(del.data.expense.deletedAt).toEqual(expect.any(String));
    expect(rereads).toBe(0);
    expect((await call(db, "GET", "/expenses")).data.expenses).toHaveLength(0);

    const back = await call(db, "DELETE", `/expenses/${exp.id}?restore=1`);
    expect(back.status).toBe(200);
    expect(back.data.expense.deletedAt).toBeNull();
    expect((await call(db, "GET", "/expenses")).data.expenses).toHaveLength(1);

    expect((await call(db, "DELETE", "/expenses/exp_nope")).status).toBe(404);
  });
});

describe("OpenSplit: Splitwise import and export", () => {
  const CSV = [
    "Date,Description,Category,Cost,Currency,Me Myself,Rahul,Priya",
    "",
    "2026-01-05,Dinner,Dining out,60.00,USD,40.00,-20.00,-20.00",
    "2026-01-06,Cab,Taxi,30.00,USD,-10.00,20.00,-10.00",
    "2026-01-07,Rahul paid Me Myself,Payment,10.00,USD,-10.00,10.00,0.00",
    "",
    "2026-01-07,Total balance, , ,USD,20.00,10.00,-30.00",
  ].join("\n");

  it("previews without writing anything", async () => {
    const db = d1();
    const res = await call(db, "POST", "/import/splitwise", { csv: CSV, dryRun: true });
    expect(res.status).toBe(200);
    expect(res.data.preview).toMatchObject({
      members: ["Me Myself", "Rahul", "Priya"],
      expenseCount: 2,
      paymentCount: 1,
      currencies: ["USD"],
      totalsMatch: true,
    });
    expect((await call(db, "GET", "/groups")).data.groups).toHaveLength(0);
  });

  it("imports a group whose balances match the file, then exports and re-imports it", async () => {
    const db = d1();
    const priya = (await call(db, "POST", "/friends", { displayName: "Priya", email: "p@example.com" })).data.friend;
    const res = await call(db, "POST", "/import/splitwise", {
      csv: CSV,
      groupName: "Goa",
      groupType: "trip",
      mapping: {
        "Me Myself": { kind: "me" },
        Rahul: { kind: "new", email: "rahul@example.com" },
        Priya: { kind: "user", userId: priya.userId },
      },
    });
    expect(res.status).toBe(201);
    expect(res.data).toMatchObject({ expensesImported: 2, paymentsImported: 1, balancesMatch: true });
    const group = res.data.group;

    const balances = (await call(db, "GET", `/groups/${group.id}/balances`)).data;
    const byName = Object.fromEntries(
      balances.members.map((m: { userId: string; displayName: string; balances: Array<{ amountCents: number }> }) => [
        m.userId === ME ? "me" : m.displayName,
        m.balances[0]?.amountCents ?? 0,
      ]),
    );
    expect(byName).toMatchObject({ me: 2000, Rahul: 1000, Priya: -3000 });

    // Export in Splitwise format and import that file into a fresh group.
    const exported = await handleExport(db, group.id);
    expect(exported.status).toBe(200);
    expect(exported.headers.get("content-disposition")).toBe('attachment; filename="Goa_export.csv"');
    const csv2 = await exported.text();
    const names = parseFirstLine(csv2);
    const again = await call(db, "POST", "/import/splitwise", {
      csv: csv2,
      groupName: "Goa (copy)",
      mapping: Object.fromEntries(names.map((n) => [n, { kind: "new" }])),
    });
    expect(again.status).toBe(201);
    expect(again.data.balancesMatch).toBe(true);
  });

  it("names an unnamed group and its payments for the import, not another product", async () => {
    const db = d1();
    const res = await call(db, "POST", "/import/splitwise", {
      csv: CSV,
      mapping: { "Me Myself": { kind: "me" }, Rahul: { kind: "new" }, Priya: { kind: "new" } },
    });
    expect(res.status).toBe(201);
    expect(res.data.group.name).toBe("Imported group");
    const { settlements } = (await call(db, "GET", `/settlements?groupId=${res.data.group.id}`)).data;
    expect(settlements.map((s: { note: string | null }) => s.note)).toEqual(["Imported from CSV"]);
  });

  it("rejects a non-Splitwise file, missing mapping and two 'me' columns", async () => {
    const db = d1();
    expect((await call(db, "POST", "/import/splitwise", { csv: "a,b\n1,2", dryRun: true })).status).toBe(422);
    expect((await call(db, "POST", "/import/splitwise", { csv: CSV, mapping: { Rahul: { kind: "new" } } })).status).toBe(422);
    const twoMe = await call(db, "POST", "/import/splitwise", {
      csv: CSV,
      mapping: { "Me Myself": { kind: "me" }, Rahul: { kind: "me" }, Priya: { kind: "new" } },
    });
    expect(twoMe.status).toBe(422);
    expect((await call(db, "GET", "/groups")).data.groups).toHaveLength(0);
  });

  it("requires a group for Splitwise-format export", async () => {
    const db = d1();
    expect((await call(db, "GET", "/export?format=splitwise")).status).toBe(422);
  });
});

async function handleExport(db: D1Database, groupId: string) {
  return handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${ORG}/splits/export?format=splitwise&groupId=${groupId}`),
    env(db),
    "req_test",
    { subjectId: ME, subjectType: "user" },
  );
}

function parseFirstLine(csv: string): string[] {
  return csv.split("\n")[0]!.split(",").slice(5).map((c) => c.replace(/^"|"$/g, "").replace(/""/g, '"'));
}

async function callAs(db: D1Database, who: { id: string; email: string }, method: string, path: string, body?: unknown) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${ORG}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": who.email },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    env(db),
    "req_test",
    { subjectId: who.id, subjectType: "user" },
  );
  const json = (await res.json()) as { data?: any; error?: { code: string } }; // eslint-disable-line @typescript-eslint/no-explicit-any
  return { status: res.status, data: json.data, error: json.error };
}

describe("OpenSplit: claiming a placeholder person", () => {
  const RAHUL = { id: "usr_rahul", email: "rahul@example.com" };

  async function groupWithRahulOwing(db: D1Database, rahulEmail?: string) {
    const g = (await call(db, "POST", "/groups", {
      name: "Flat",
      members: [{ displayName: "Rahul", ...(rahulEmail ? { email: rahulEmail } : {}) }],
    })).data.group;
    const placeholder = g.members.find((m: { displayName: string }) => m.displayName === "Rahul").userId;
    await call(db, "POST", "/expenses", {
      groupId: g.id, description: "Rent", amountCents: 10000, currency: "USD", splitMethod: "equal",
      paidByUserId: ME, participants: [{ userId: ME }, { userId: placeholder }],
    });
    return { g, placeholder };
  }

  it("previews the invite with the placeholders, and auto-claims on a matching email", async () => {
    const db = d1();
    const { g, placeholder } = await groupWithRahulOwing(db, "Rahul@Example.com");
    const preview = await callAs(db, RAHUL, "GET", `/invites/${g.inviteCode}`);
    expect(preview.data).toMatchObject({
      alreadyMember: false,
      claimable: [{ userId: placeholder, displayName: "Rahul", emailMatches: true }],
    });

    const joined = await callAs(db, RAHUL, "POST", `/invites/${g.inviteCode}/join`, {});
    expect(joined.status).toBe(200);
    const ids = joined.data.group.members.map((m: { userId: string }) => m.userId);
    expect(ids).toContain(RAHUL.id);
    expect(ids).not.toContain(placeholder);

    const bal = (await call(db, "GET", `/groups/${g.id}/balances`)).data;
    const rahul = bal.members.find((m: { userId: string }) => m.userId === RAHUL.id);
    expect(rahul.balances).toEqual([{ currency: "USD", amountCents: -5000 }]);
  });

  async function personCode(db: D1Database, groupId: string, userId: string): Promise<string> {
    const r = await call(db, "POST", `/groups/${groupId}/members/${userId}/invite`);
    expect(r.status).toBe(200);
    return r.data.invite.code as string;
  }

  it("joins as the person a personal invite was made for, with no list to pick from", async () => {
    const db = d1();
    const { g, placeholder } = await groupWithRahulOwing(db);
    const code = await personCode(db, g.id, placeholder);
    expect(await personCode(db, g.id, placeholder)).toBe(code); // same link each time until used

    const preview = await callAs(db, RAHUL, "GET", `/invites/${code}`);
    expect(preview.data.person).toEqual(expect.objectContaining({ userId: placeholder, displayName: "Rahul" }));
    expect(preview.data.claimable).toEqual([]);

    const joined = await callAs(db, RAHUL, "POST", `/invites/${code}/join`);
    expect(joined.status).toBe(200);
    expect(joined.data.group.members.map((m: { userId: string }) => m.userId).sort()).toEqual([ME, RAHUL.id].sort());

    // Used: nobody else can become Rahul with it, and a fresh one isn't made for a real account.
    const sam = { id: "usr_sam", email: "sam@example.com" };
    expect((await callAs(db, sam, "GET", `/invites/${code}`)).data.used).toBe(true);
    expect((await callAs(db, sam, "POST", `/invites/${code}/join`)).status).toBe(410);
    expect((await call(db, "POST", `/groups/${g.id}/members/${RAHUL.id}/invite`)).status).toBe(409);
  });

  it("ignores picking someone on the group link: you join as yourself", async () => {
    const db = d1();
    const { g, placeholder } = await groupWithRahulOwing(db);
    const joined = await callAs(db, RAHUL, "POST", `/invites/${g.inviteCode}/join`, { claimUserId: placeholder });
    expect(joined.data.group.members).toHaveLength(3);
    expect((await callAs(db, RAHUL, "POST", `/groups/${g.id}/claim`, { claimUserId: placeholder })).status).toBe(403);
    expect((await callAs(db, RAHUL, "GET", `/invites/${g.inviteCode}`)).data.claimable).toEqual([]);
  });

  it("a personal invite works even when the person was added with another email", async () => {
    const db = d1();
    const { g, placeholder } = await groupWithRahulOwing(db, "rahul.old@example.com");
    const code = await personCode(db, g.id, placeholder);
    expect((await callAs(db, RAHUL, "POST", `/invites/${code}/join`)).status).toBe(200);
  });

  it("only members can make personal invites, and only for people in the group", async () => {
    const db = d1();
    const { g, placeholder } = await groupWithRahulOwing(db);
    expect((await callAs(db, { id: "usr_sam", email: "s@x.com" }, "POST", `/groups/${g.id}/members/${placeholder}/invite`)).status).toBe(404);
    expect((await call(db, "POST", `/groups/${g.id}/members/frn_nobody/invite`)).status).toBe(404);
  });

  it("refuses to merge when you and the placeholder share an expense", async () => {
    const db = d1();
    const { g, placeholder } = await groupWithRahulOwing(db);
    const code = await personCode(db, g.id, placeholder);
    await callAs(db, RAHUL, "POST", `/invites/${g.inviteCode}/join`);
    await callAs(db, RAHUL, "POST", "/expenses", {
      groupId: g.id, description: "Pizza", amountCents: 3000, currency: "USD", splitMethod: "equal",
      paidByUserId: RAHUL.id, participants: [{ userId: RAHUL.id }, { userId: placeholder }],
    });
    expect((await callAs(db, RAHUL, "POST", `/invites/${code}/join`)).status).toBe(409);
  });
});

describe("OpenSplit: UPI payment handles", () => {
  it("sets, validates, lists and clears your own UPI ID", async () => {
    const db = d1();
    expect((await call(db, "PUT", `/payment-handles/${ME}`, { upiId: "not a upi" })).status).toBe(422);
    const set = await call(db, "PUT", `/payment-handles/${ME}`, { upiId: " me.pay@okhdfcbank " });
    expect(set.status).toBe(200);
    expect(set.data.handle.upiId).toBe("me.pay@okhdfcbank");
    await call(db, "PUT", `/payment-handles/${ME}`, { upiId: "me2@ybl" });
    expect((await call(db, "GET", "/payment-handles")).data.handles).toEqual([
      expect.objectContaining({ userId: ME, upiId: "me2@ybl" }),
    ]);
    await call(db, "PUT", `/payment-handles/${ME}`, { upiId: null });
    expect((await call(db, "GET", "/payment-handles")).data.handles).toEqual([]);
  });

  it("lets you set one for a friend without an account, never for another real user", async () => {
    const db = d1();
    const f = (await call(db, "POST", "/friends", { displayName: "Asha" })).data.friend;
    expect((await call(db, "PUT", `/payment-handles/${f.userId}`, { upiId: "asha@okaxis" })).status).toBe(200);
    expect((await call(db, "PUT", "/payment-handles/usr_someone_else", { upiId: "x@ybl" })).status).toBe(403);
  });

  it("moves a placeholder's UPI ID to the person who claims them", async () => {
    const db = d1();
    const g = (await call(db, "POST", "/groups", { name: "Trip", members: [{ displayName: "Rahul" }] })).data.group;
    const ph = g.members.find((m: { displayName: string }) => m.displayName === "Rahul").userId;
    await call(db, "PUT", `/payment-handles/${ph}`, { upiId: "rahul@oksbi" });
    const code = (await call(db, "POST", `/groups/${g.id}/members/${ph}/invite`)).data.invite.code;
    await callAs(db, { id: "usr_rahul", email: "r@example.com" }, "POST", `/invites/${code}/join`);
    const handles = (await call(db, "GET", "/payment-handles")).data.handles;
    expect(handles).toEqual([expect.objectContaining({ userId: "usr_rahul", upiId: "rahul@oksbi" })]);
  });
});

describe("OpenSplit: managing a recurring expense", () => {
  it("changes cadence and start date, pauses, and deletes", async () => {
    const db = d1();
    const created = await call(db, "POST", "/recurring", {
      description: "Netflix", cadence: "monthly", nextRunDate: "2026-12-01",
      expenseTemplate: {
        description: "Netflix", amountCents: 64900, currency: "INR", splitMethod: "equal",
        paidByUserId: ME, participants: [{ userId: ME }],
      },
    });
    expect(created.status).toBe(201);
    const id = created.data.rule.id;

    const moved = await call(db, "PATCH", `/recurring/${id}`, { cadence: "yearly", nextRunDate: "2027-01-15", active: false });
    expect(moved.data.rule).toMatchObject({ cadence: "yearly", nextRunDate: "2027-01-15", active: false });
    expect((await call(db, "PATCH", `/recurring/${id}`, { cadence: "daily" })).status).toBe(422);

    expect((await call(db, "DELETE", `/recurring/${id}`)).status).toBe(200);
    expect((await call(db, "GET", "/recurring")).data.rules).toEqual([]);
    expect((await call(db, "DELETE", `/recurring/${id}`)).status).toBe(404);
  });
});

describe("OpenSplit: joining a group from another account", () => {
  const SAM_ORG_UUID = "7a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
  const SAM_ORG = orgPublicId(SAM_ORG_UUID);
  const SAM = "usr_sam";

  async function asSam(db: D1Database, method: string, path: string, body?: unknown) {
    const res = await handleSplitsRoute(
      new Request(`https://api.test/v1/organizations/${SAM_ORG}/splits${path}`, {
        method,
        headers: { "content-type": "application/json", "x-actor-email": "sam@example.com" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      {
        PLATFORM_DB: db,
        MEMBERSHIP_WORKER: {
          fetch: async () => Response.json({ data: { memberships: [{ orgId: SAM_ORG_UUID, role: "owner" }] } }),
        },
      } as never,
      "req_test",
      { subjectId: SAM, subjectType: "user" },
    );
    const json = (await res.json()) as { data?: any; error?: { code: string } }; // eslint-disable-line @typescript-eslint/no-explicit-any
    return { status: res.status, data: json.data };
  }

  it("joins by code from their own org, sees the group, and adds and settles in it", async () => {
    const db = d1();
    const g = (await call(db, "POST", "/groups", { name: "Goa trip" })).data.group;
    const typed = `${g.inviteCode.slice(0, 4).toUpperCase()}-${g.inviteCode.slice(4)} `;

    const preview = await asSam(db, "GET", `/invites/${encodeURIComponent(typed)}`);
    expect(preview.status).toBe(200);
    expect(preview.data.group.name).toBe("Goa trip");
    expect((await asSam(db, "POST", `/invites/${g.inviteCode}/join`)).status).toBe(200);

    const groups = (await asSam(db, "GET", "/groups")).data.groups;
    expect(groups.map((x: { id: string }) => x.id)).toContain(g.id);
    expect((await asSam(db, "GET", `/groups/${g.id}`)).status).toBe(200);

    const added = await asSam(db, "POST", "/expenses", {
      groupId: g.id, description: "Fuel", amountCents: 2000, currency: "INR", splitMethod: "equal",
      paidByUserId: SAM, participants: [{ userId: ME }, { userId: SAM }],
    });
    expect(added.status).toBe(201);
    expect((await asSam(db, "GET", `/expenses/${added.data.expense.id}`)).status).toBe(200);

    // The owner sees Sam's expense in their own org.
    const mine = (await call(db, "GET", `/expenses?groupId=${g.id}`)).data.expenses;
    expect(mine.map((e: { id: string }) => e.id)).toContain(added.data.expense.id);
    const samBal = (await asSam(db, "GET", "/balances")).data;
    expect(JSON.stringify(samBal)).toContain(g.id);
  });

  it("can't reach a group in another org they never joined", async () => {
    const db = d1();
    const g = (await call(db, "POST", "/groups", { name: "Private" })).data.group;
    expect((await asSam(db, "GET", `/groups/${g.id}`)).status).toBe(404);
    expect((await asSam(db, "GET", `/expenses?groupId=${g.id}`)).data.expenses).toEqual([]);
    expect((await asSam(db, "GET", "/groups")).data.groups).toEqual([]);
    expect((await asSam(db, "GET", "/invites/nope")).status).toBe(404);
  });
});

describe("SplitEco: admin analytics", () => {
  async function get(db: D1Database, email: string, path: string, adminEmails?: string) {
    const res = await handleSplitsRoute(
      new Request(`https://api.test/v1/organizations/${ORG}/splits${path}`, { headers: { "x-actor-email": email } }),
      { ...(env(db) as object), ...(adminEmails ? { ADMIN_EMAILS: adminEmails } : {}) } as never,
      "req_test",
      { subjectId: ME, subjectType: "user" },
    );
    return { status: res.status, data: ((await res.json()) as { data?: any }).data }; // eslint-disable-line @typescript-eslint/no-explicit-any
  }

  it("is a 404 for everyone not listed, and counts usage for an admin", async () => {
    const db = d1();
    const g = (await call(db, "POST", "/groups", { name: "Flat" })).data.group;
    await call(db, "POST", "/expenses", {
      groupId: g.id, description: "Rent", amountCents: 5000, currency: "INR", splitMethod: "equal",
      paidByUserId: ME, participants: [{ userId: ME }],
    });
    expect((await get(db, "me@example.com", "/admin/me")).status).toBe(404);
    expect((await get(db, "me@example.com", "/admin/analytics", "boss@example.com")).status).toBe(404);
    expect((await get(db, "Me@Example.com", "/admin/me", "boss@example.com, me@example.com")).status).toBe(200);
    const a = await get(db, "me@example.com", "/admin/analytics?days=14", "me@example.com");
    expect(a.status).toBe(200);
    expect(a.data.totals.groups).toBe(1);
    expect(a.data.totals.expenses).toBe(1);
    expect(a.data.daily.days).toHaveLength(14);
    expect(a.data.daily.expenses.at(-1)).toBe(1);
    expect(a.data.volume).toEqual([{ currency: "INR", cents: 5000 }]);
  });
});

describe("SplitEco: UPI IDs across accounts", () => {
  const SAM_ORG_UUID = "7a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
  const SAM_ORG = orgPublicId(SAM_ORG_UUID);
  const SAM = "usr_sam";
  async function asSam(db: D1Database, method: string, path: string, body?: unknown) {
    const res = await handleSplitsRoute(
      new Request(`https://api.test/v1/organizations/${SAM_ORG}/splits${path}`, {
        method,
        headers: { "content-type": "application/json", "x-actor-email": "sam@example.com" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      {
        PLATFORM_DB: db,
        MEMBERSHIP_WORKER: { fetch: async () => Response.json({ data: { memberships: [{ orgId: SAM_ORG_UUID, role: "owner" }] } }) },
      } as never,
      "req_test",
      { subjectId: SAM, subjectType: "user" },
    );
    return { status: res.status, data: ((await res.json()) as { data?: any }).data }; // eslint-disable-line @typescript-eslint/no-explicit-any
  }

  it("shows a group member's own UPI ID, set in their account, to the person settling up", async () => {
    const db = d1();
    const g = (await call(db, "POST", "/groups", { name: "Trip" })).data.group;
    await asSam(db, "POST", `/invites/${g.inviteCode}/join`);
    expect((await asSam(db, "PUT", `/payment-handles/${SAM}`, { upiId: "sam@okaxis" })).status).toBe(200);

    const mine = (await call(db, "GET", "/payment-handles")).data.handles;
    expect(mine).toContainEqual(expect.objectContaining({ userId: SAM, upiId: "sam@okaxis" }));

    await asSam(db, "PUT", `/payment-handles/${SAM}`, { upiId: null });
    expect((await call(db, "GET", "/payment-handles")).data.handles.some((h: { userId: string }) => h.userId === SAM)).toBe(false);
  });

  it("doesn't show the UPI ID of someone you share no group with", async () => {
    const db = d1();
    await asSam(db, "PUT", `/payment-handles/${SAM}`, { upiId: "sam@okaxis" });
    expect((await call(db, "GET", "/payment-handles")).data.handles).toEqual([]);
  });
});

describe("SplitEco: names come from people's profiles", () => {
  it("returns each account's profile photo for members, balances and friends", async () => {
    const db = d1();
    const RID = "usr_f0a0becf4d5043d2b5f757e49136e0e5";
    const PIC = "https://lh3.googleusercontent.com/a/photo";
    await db.prepare(`INSERT INTO identity_users (id, email, email_lower, display_name, avatar_url) VALUES ('f0a0becf-4d50-43d2-b5f7-57e49136e0e5', 'p@x.com', 'p@x.com', 'Pia', ?)`).bind(PIC).run();
    const g = (await call(db, "POST", "/groups", { name: "Trip" })).data.group;
    await callAs(db, { id: RID, email: "p@x.com" }, "POST", `/invites/${g.inviteCode}/join`);
    const one = (await call(db, "GET", `/groups/${g.id}`)).data.group;
    expect(one.members.find((m: { userId: string }) => m.userId === RID).avatarUrl).toBe(PIC);
    const list = (await call(db, "GET", "/groups")).data.groups;
    expect(list[0].members.find((m: { userId: string }) => m.userId === RID).avatarUrl).toBe(PIC);
    await call(db, "POST", "/expenses", {
      groupId: g.id, description: "Fuel", amountCents: 1000, currency: "INR", splitMethod: "equal",
      paidByUserId: ME, participants: [{ userId: ME }, { userId: RID }],
    });
    const friends = (await call(db, "GET", "/balances")).data.friends;
    expect(friends.find((f: { userId: string }) => f.userId === RID).avatarUrl).toBe(PIC);
    const gb = (await call(db, "GET", `/groups/${g.id}/balances`)).data;
    expect(gb.members.find((m: { userId: string }) => m.userId === RID).avatarUrl).toBe(PIC);
  });

  it("shows a member's profile name instead of their email, in the group and in balances", async () => {
    const db = d1();
    // identity_users keeps the UUID; splits rows use the public usr_<hex> id.
    const RID = "usr_e0a0becf4d5043d2b5f757e49136e0e5";
    await db.prepare(`INSERT INTO identity_users (id, email, email_lower, display_name) VALUES ('e0a0becf-4d50-43d2-b5f7-57e49136e0e5', 'r@x.com', 'r@x.com', 'Rahul Varghese')`).run();
    const g = (await call(db, "POST", "/groups", { name: "Flat" })).data.group;
    const joined = await callAs(db, { id: RID, email: "rahul.v@example.com" }, "POST", `/invites/${g.inviteCode}/join`);
    expect(joined.status).toBe(200);
    // Stored at join, and read back, as the profile name — never "rahul.v".
    const group = (await call(db, "GET", `/groups/${g.id}`)).data.group;
    expect(group.members.find((m: { userId: string }) => m.userId === RID).displayName).toBe("Rahul Varghese");
    // Renamed later: everyone sees the new name.
    await db.prepare(`UPDATE identity_users SET display_name = 'Rahul V' WHERE email = 'r@x.com'`).run();
    const groups = (await call(db, "GET", "/groups")).data.groups;
    expect(groups[0].members.find((m: { userId: string }) => m.userId === RID).displayName).toBe("Rahul V");
    await call(db, "POST", "/expenses", {
      groupId: g.id, description: "Rent", amountCents: 1000, currency: "INR", splitMethod: "equal",
      paidByUserId: ME, participants: [{ userId: ME }, { userId: RID }],
    });
    const friends = (await call(db, "GET", "/balances")).data.friends;
    expect(friends.find((f: { userId: string }) => f.userId === RID).displayName).toBe("Rahul V");
  });

  it("names someone from another account's group instead of showing their id", async () => {
    const db = d1();
    const g = (await call(db, "POST", "/groups", { name: "Trip", members: [{ displayName: "Asha" }] })).data.group;
    const asha = g.members.find((m: { displayName: string }) => m.displayName === "Asha").userId;
    await call(db, "POST", "/expenses", {
      groupId: g.id, description: "Fuel", amountCents: 2000, currency: "INR", splitMethod: "equal",
      paidByUserId: ME, participants: [{ userId: ME }, { userId: asha }],
    });
    // Her member row now lives under another org; the balance still names her.
    await db.prepare(`UPDATE split_group_members SET org_id = 'other-org' WHERE user_id = ?`).bind(asha).run();
    const friends = (await call(db, "GET", "/balances")).data.friends;
    expect(friends.find((f: { userId: string }) => f.userId === asha).displayName).toBe("Asha");
  });
});

describe("SplitEco: idempotent writes", () => {
  async function post(db: D1Database, key: string | null, body: unknown) {
    const res = await handleSplitsRoute(
      new Request(`https://api.test/v1/organizations/${ORG}/splits/expenses`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-actor-email": "me@example.com", ...(key ? { "idempotency-key": key } : {}) },
        body: JSON.stringify(body),
      }),
      env(db),
      "req_test",
      { subjectId: ME, subjectType: "user" },
    );
    return { status: res.status, replayed: res.headers.get("idempotent-replayed"), data: ((await res.json()) as { data?: any }).data }; // eslint-disable-line @typescript-eslint/no-explicit-any
  }

  it("adds one expense for a double tap or a retry with the same key, even at the same moment", async () => {
    const db = d1();
    const g = (await call(db, "POST", "/groups", { name: "Flat" })).data.group;
    const body = { groupId: g.id, description: "Milk", amountCents: 500, currency: "INR", splitMethod: "equal", paidByUserId: ME, participants: [{ userId: ME }] };
    const [a, b] = await Promise.all([post(db, "draft-abc12345", body), post(db, "draft-abc12345", body)]);
    const c = await post(db, "draft-abc12345", body);
    expect([a.status, b.status, c.status]).toEqual([201, 201, 201]);
    expect(new Set([a.data.expense.id, b.data.expense.id, c.data.expense.id]).size).toBe(1);
    expect(c.replayed).toBe("true");
    expect((await call(db, "GET", `/expenses?groupId=${g.id}`)).data.expenses).toHaveLength(1);

    // A new key (or none) is a new expense.
    await post(db, "draft-other999", body);
    await post(db, null, body);
    expect((await call(db, "GET", `/expenses?groupId=${g.id}`)).data.expenses).toHaveLength(3);
  });
});

describe("SplitEco: forgetting an account before it is deleted", () => {
  it("removes what is only yours and leaves balances others rely on, under 'Deleted user'", async () => {
    const db = d1();
    const RAHUL = { id: "usr_e0a0becf4d5043d2b5f757e49136e0e5", email: "rahul@example.com" };
    const g = (await call(db, "POST", "/groups", { name: "Flat" })).data.group;
    await callAs(db, RAHUL, "POST", `/invites/${g.inviteCode}/join`);
    await callAs(db, RAHUL, "PUT", `/payment-handles/${RAHUL.id}`, { upiId: "rahul@oksbi" });
    await call(db, "POST", "/expenses", {
      groupId: g.id, description: "Rent", amountCents: 1000, currency: "INR", splitMethod: "equal",
      paidByUserId: ME, participants: [{ userId: ME }, { userId: RAHUL.id }],
    });

    expect((await callAs(db, RAHUL, "POST", "/account/forget")).status).toBe(200);

    const members = (await call(db, "GET", `/groups/${g.id}`)).data.group.members;
    expect(members.find((m: { userId: string }) => m.userId === RAHUL.id)).toEqual(
      expect.objectContaining({ displayName: "Deleted user", email: null }),
    );
    expect((await call(db, "GET", "/payment-handles")).data.handles).toEqual([]);
    // The expense (and what Rahul owes) is still there for the group.
    expect((await call(db, "GET", `/expenses?groupId=${g.id}`)).data.expenses).toHaveLength(1);
    expect((await call(db, "GET", "/balances")).data.friends.find((f: { userId: string }) => f.userId === RAHUL.id).displayName).toBe("Deleted user");
  });

  it("refuses removing a friend you share a group with, then allows it once the group is gone", async () => {
    const db = d1();
    const gijo = (await call(db, "POST", "/friends", { displayName: "Gijo" })).data.friend;
    const group = (await call(db, "POST", "/groups", { name: "Flat", members: [{ userId: gijo.userId, displayName: "Gijo" }] })).data.group;
    const other = (await call(db, "POST", "/groups", { name: "Trip", members: [{ userId: gijo.userId, displayName: "Gijo" }] })).data.group;

    const blocked = await call(db, "DELETE", `/friends/${gijo.userId}`);
    expect(blocked.status).toBe(409);
    expect(blocked.error?.code).toBe("precondition_failed");
    expect((blocked.error as { details?: { reason?: string; sharedGroups?: number } } | undefined)?.details).toMatchObject({
      reason: "shared_groups",
      sharedGroups: 2,
    });

    expect((await call(db, "DELETE", `/groups/${group.id}/members/${gijo.userId}`)).status).toBe(200);
    expect((await call(db, "DELETE", `/groups/${other.id}/members/${gijo.userId}`)).status).toBe(200);

    expect((await call(db, "DELETE", `/friends/${gijo.userId}`)).status).toBe(200);
    expect((await call(db, "GET", "/friends")).data.friends).toHaveLength(0);
  });
});

describe("SplitEco: live events after writes (realtime RT-2)", () => {
  type Sent = { to: string; event: { type: string; groupId?: string | null; id?: string | null; by?: string | null } };
  function hubEnv(db: D1Database, sent: Sent[]) {
    return {
      PLATFORM_DB: db,
      MEMBERSHIP_WORKER: { fetch: async () => Response.json({ data: { memberships: [{ orgId: ORG_UUID, role: "owner" }] } }) },
      REALTIME_HUB: {
        idFromName: (n: string) => n,
        get: (id: string) => ({
          publish: async (event: Sent["event"]) => {
            sent.push({ to: id, event });
            return sent.length;
          },
          closeAll: async () => undefined,
        }),
      },
    } as never;
  }
  async function send(db: D1Database, sent: Sent[], method: string, path: string, body?: unknown, who = { id: ME, email: "me@example.com" }, key?: string) {
    const res = await handleSplitsRoute(
      new Request(`https://api.test/v1/organizations/${ORG}/splits${path}`, {
        method,
        headers: { "content-type": "application/json", "x-actor-email": who.email, ...(key ? { "idempotency-key": key } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      hubEnv(db, sent),
      "req_test",
      { subjectId: who.id, subjectType: "user" },
    );
    return { status: res.status, data: ((await res.json()) as { data?: any }).data }; // eslint-disable-line @typescript-eslint/no-explicit-any
  }

  it("tells every member with an account (and the actor's other devices), never placeholders", async () => {
    const db = d1();
    const sent: Sent[] = [];
    const RAHUL = { id: "usr_rahul", email: "rahul@example.com" };
    const g = (await send(db, sent, "POST", "/groups", { name: "Trip", members: [{ displayName: "Asha" }] })).data.group;
    await send(db, sent, "POST", `/invites/${g.inviteCode}/join`, undefined, RAHUL);
    sent.length = 0;

    const asha = g.members.find((m: { displayName: string }) => m.displayName === "Asha").userId;
    const body = { groupId: g.id, description: "Fuel", amountCents: 900, currency: "INR", splitMethod: "equal", paidByUserId: ME, participants: [{ userId: ME }, { userId: asha }, { userId: RAHUL.id }] };
    const e = (await send(db, sent, "POST", "/expenses", body, undefined, "key-fuel-0001")).data.expense;
    expect(sent.map((s) => s.to).sort()).toEqual([ME, RAHUL.id].sort());
    expect(sent[0]!.event).toEqual(expect.objectContaining({ type: "expense.added", groupId: g.id, id: e.id, by: ME }));

    // A replayed retry doesn't announce twice.
    sent.length = 0;
    await send(db, sent, "POST", "/expenses", body, undefined, "key-fuel-0001");
    expect(sent).toHaveLength(0);

    // A comment finds its group through the expense.
    await send(db, sent, "POST", `/expenses/${e.id}/comments`, { body: "paid in cash", authorName: "Me" }, RAHUL);
    expect(sent.map((s) => s.event.type)).toEqual(["comment.added", "comment.added"]);
    expect(sent[0]!.event.groupId).toBe(g.id);

    // Reads announce nothing.
    sent.length = 0;
    await send(db, sent, "GET", "/balances");
    expect(sent).toHaveLength(0);
  });

  it("a 1:1 expense reaches just the two people on it", async () => {
    const db = d1();
    const sent: Sent[] = [];
    await send(db, sent, "POST", "/expenses", {
      groupId: null, description: "Coffee", amountCents: 300, currency: "INR", splitMethod: "equal",
      paidByUserId: ME, participants: [{ userId: ME }, { userId: "usr_sam" }],
    });
    expect(sent.map((s) => s.to).sort()).toEqual([ME, "usr_sam"].sort());
    expect(sent[0]!.event.groupId).toBeNull();
  });

  it("doesn't count a deleted group, or one you left, as shared with a friend", async () => {
    const db = d1();
    const gijo = (await call(db, "POST", "/friends", { displayName: "Gijo" })).data.friend;
    const deleted = (await call(db, "POST", "/groups", { name: "Old flat", members: [{ userId: gijo.userId, displayName: "Gijo" }] })).data.group;
    const left = (await call(db, "POST", "/groups", { name: "Trip", members: [{ userId: gijo.userId, displayName: "Gijo" }, { displayName: "Anu" }] })).data.group;
    expect((await call(db, "DELETE", `/groups/${deleted.id}`)).status).toBeLessThan(300);
    expect((await call(db, "DELETE", `/groups/${left.id}/members/${ME}`)).status).toBe(200);

    const balances = await call(db, "GET", "/balances");
    const g = balances.data.friends.find((f: { userId: string }) => f.userId === gijo.userId);
    expect(g.sharedGroupIds).toEqual([]);
    expect((await call(db, "DELETE", `/friends/${gijo.userId}`)).status).toBe(200);
  });
});
