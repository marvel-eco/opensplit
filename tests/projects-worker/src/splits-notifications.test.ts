/**
 * SplitEco in-app notifications: who gets one, preferences, the cross-org
 * inbox, read state and reminders. Real migrations on node:sqlite.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { handleSplitsRoute } from "../../../apps/projects-worker/src/splits/router.js";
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

const migrations = join(process.cwd(), "../../packages/db/src/migrations");
type Row = Record<string, unknown>;

function d1(): { db: D1Database; sqlite: SqliteDb } {
  const sqlite = new DatabaseSync(":memory:");
  for (const m of [
    "200_opensplit_ledger",
    "210_opensplit_friends",
    "220_opensplit_settlement_comments",
    "230_opensplit_expense_history",
    "240_opensplit_payment_handles",
    "300_opensplit_events",
    "350_opensplit_open_splits",
    "360_opensplit_expense_source",
    "280_opensplit_notifications",
    "290_opensplit_bills",
    "340_opensplit_bills_r2",
  ]) {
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
  const db = {
    prepare: (sql: string) => stmt(sql),
    // Like D1: run each in order, return each statement's rows.
    batch: async (list: Array<{ all: () => Promise<unknown> }>) => {
      const out: unknown[] = [];
      for (const s of list) out.push(await s.all());
      return out;
    },
  } as unknown as D1Database;
  return { db, sqlite };
}

const ORG_A = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const ORG_B = "7a1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const ME = "usr_me";
const BOB = "usr_bob";
const CAT = "usr_cat";

function env(db: D1Database) {
  return {
    PLATFORM_DB: db,
    MEMBERSHIP_WORKER: {
      fetch: async () => Response.json({ data: { memberships: [{ orgId: ORG_A, role: "owner" }] } }),
    },
  } as never;
}

async function call(db: D1Database, method: string, path: string, body?: unknown, as = ME, org = ORG_A) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${orgPublicId(org)}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": `${as.slice(4)}@example.com` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    env(db),
    "req_test",
    { subjectId: as, subjectType: "user" },
  );
  const json = (await res.json()) as { data?: Record<string, unknown>; error?: { code: string } };
  return { status: res.status, data: json.data as any, error: json.error }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const inbox = async (db: D1Database, as: string, org = ORG_A) => (await call(db, "GET", "/notifications", undefined, as, org)).data;

/** A group in ORG_A with me, Bob, Cat (real) and Rahul (placeholder). */
async function setup(db: D1Database) {
  const created = await call(db, "POST", "/groups", { name: "Goa trip", type: "trip", members: [{ displayName: "Rahul" }] });
  const group = created.data.group;
  const rahul = group.members.find((m: { displayName: string }) => m.displayName === "Rahul").userId as string;
  await call(db, "POST", `/groups/${group.id}/members`, { displayName: "Bob", userId: BOB });
  await call(db, "POST", `/groups/${group.id}/members`, { displayName: "Cat", userId: CAT });
  return { group, rahul };
}

describe("SplitEco notifications: who gets one", () => {
  it("member_added goes to the added real user only", async () => {
    const { db, sqlite } = d1();
    await setup(db);
    const bob = await inbox(db, BOB);
    expect(bob.notifications.map((n: { type: string }) => n.type)).toEqual(["member_added"]);
    expect(bob.notifications[0].title).toBe("me added you to “Goa trip”");
    expect(bob.notifications[0].groupName).toBe("Goa trip");
    const rows = sqlite.prepare("SELECT recipient_user_id FROM split_notifications").all() as Row[];
    expect(rows.map((r) => r.recipient_user_id).sort()).toEqual([BOB, CAT]);
  });

  it("expense_added/updated/deleted reach payers and sharers, never the actor or placeholders", async () => {
    const { db, sqlite } = d1();
    const { group, rahul } = await setup(db);
    sqlite.exec("DELETE FROM split_notifications");
    const exp = await call(db, "POST", "/expenses", {
      groupId: group.id,
      description: "Dinner",
      amountCents: 100000,
      currency: "INR",
      splitMethod: "equal",
      paidByUserId: ME,
      participants: [{ userId: ME }, { userId: BOB }, { userId: rahul }, { userId: CAT }],
    });
    expect(exp.status).toBe(201);
    const bob = await inbox(db, BOB);
    expect(bob.notifications[0]).toMatchObject({
      type: "expense_added",
      title: "me added “Dinner”",
      body: "You owe ₹250.00 · Goa trip",
      groupId: group.id,
      expenseId: exp.data.expense.id,
      actorUserId: ME,
      amountCents: 100000,
      currency: "INR",
      readAt: null,
    });
    const recips = () =>
      (sqlite.prepare("SELECT DISTINCT recipient_user_id AS r FROM split_notifications").all() as Row[]).map((x) => x.r).sort();
    expect(recips()).toEqual([BOB, CAT]);

    await call(db, "PATCH", `/expenses/${exp.data.expense.id}`, { description: "Dinner out" });
    expect((await inbox(db, CAT)).notifications[0]).toMatchObject({ type: "expense_updated", title: "me updated “Dinner out”" });

    await call(db, "DELETE", `/expenses/${exp.data.expense.id}`);
    expect((await inbox(db, BOB)).notifications[0]).toMatchObject({ type: "expense_deleted", title: "me deleted “Dinner out”" });
    expect(recips()).toEqual([BOB, CAT]);

    // Bob acting: I'm notified, Bob isn't.
    await call(db, "POST", "/expenses", {
      groupId: group.id, description: "Taxi", amountCents: 600, currency: "INR", splitMethod: "equal",
      paidByUserId: BOB, participants: [{ userId: ME }, { userId: BOB }],
    }, BOB);
    const mine = await inbox(db, ME);
    expect(mine.notifications[0]).toMatchObject({ type: "expense_added", title: "Bob added “Taxi”", body: "You owe ₹3.00 · Goa trip" });
    expect((await inbox(db, BOB)).notifications.some((n: { title: string }) => n.title.includes("Taxi"))).toBe(false);
  });

  it("comment_added on an expense and on a payment goes to everyone involved but the author", async () => {
    const { db, sqlite } = d1();
    const { group } = await setup(db);
    const exp = await call(db, "POST", "/expenses", {
      groupId: group.id, description: "Hotel", amountCents: 2000, currency: "USD", splitMethod: "equal",
      paidByUserId: ME, participants: [{ userId: ME }, { userId: BOB }],
    });
    sqlite.exec("DELETE FROM split_notifications");
    await call(db, "POST", `/expenses/${exp.data.expense.id}/comments`, { body: "Paid by card" }, BOB);
    const mine = await inbox(db, ME);
    expect(mine.notifications[0]).toMatchObject({ type: "comment_added", title: "Bob commented on “Hotel”", body: "Paid by card · Goa trip" });
    expect((await inbox(db, BOB)).notifications).toHaveLength(0);
    expect((await inbox(db, CAT)).notifications).toHaveLength(0);

    const pay = await call(db, "POST", "/settlements", { groupId: group.id, fromUserId: BOB, toUserId: ME, currency: "USD", amountCents: 1000 }, BOB);
    expect((await inbox(db, ME)).notifications[0]).toMatchObject({ type: "payment_recorded", title: "Bob paid you $10.00", settlementId: pay.data.settlement.id });
    await call(db, "POST", `/settlements/${pay.data.settlement.id}/comments`, { body: "thanks!" });
    expect((await inbox(db, BOB)).notifications[0]).toMatchObject({ type: "comment_added", settlementId: pay.data.settlement.id, body: "thanks! · Goa trip" });
  });

  it("payment_recorded goes to the other party only; none for a placeholder", async () => {
    const { db, sqlite } = d1();
    const { group, rahul } = await setup(db);
    sqlite.exec("DELETE FROM split_notifications");
    await call(db, "POST", "/settlements", { groupId: group.id, fromUserId: ME, toUserId: BOB, currency: "USD", amountCents: 500 });
    expect((await inbox(db, BOB)).notifications[0]).toMatchObject({ type: "payment_recorded", title: "me paid you $5.00" });
    await call(db, "POST", "/settlements", { groupId: group.id, fromUserId: rahul, toUserId: ME, currency: "USD", amountCents: 500 });
    expect((sqlite.prepare("SELECT COUNT(*) AS n FROM split_notifications").get() as Row).n).toBe(1);
  });
});

describe("SplitEco notifications: preferences", () => {
  it("defaults to all on, PUT merges, disabled types are skipped", async () => {
    const { db } = d1();
    const got = await call(db, "GET", "/notification-preferences", undefined, BOB);
    expect(Object.values(got.data.preferences).every(Boolean)).toBe(true);
    expect(Object.keys(got.data.preferences)).toHaveLength(9); // RS-5 added bill_expiring, AU-4 monthly_summary
    const put = await call(db, "PUT", "/notification-preferences", { preferences: { expense_added: false } }, BOB);
    expect(put.data.preferences).toMatchObject({ expense_added: false, reminder: true });
    expect((await call(db, "PUT", "/notification-preferences", { preferences: { nope: true } }, BOB)).status).toBe(422);

    const { group } = await setup(db);
    await call(db, "POST", "/expenses", {
      groupId: group.id, description: "Snacks", amountCents: 200, currency: "USD", splitMethod: "equal",
      paidByUserId: ME, participants: [{ userId: ME }, { userId: BOB }, { userId: CAT }],
    });
    expect((await inbox(db, BOB)).notifications.map((n: { type: string }) => n.type)).toEqual(["member_added"]);
    expect((await inbox(db, CAT)).notifications[0].type).toBe("expense_added");
  });
});

describe("SplitEco notifications: inbox", () => {
  it("lists across orgs, pages with a cursor, counts unread and marks read", async () => {
    const { db } = d1();
    await setup(db); // ORG_A: Bob gets member_added
    const inB = await call(db, "POST", "/groups", { name: "Flat" }, CAT, ORG_B);
    await call(db, "POST", `/groups/${inB.data.group.id}/members`, { displayName: "Bob", userId: BOB }, CAT, ORG_B);

    const all = await inbox(db, BOB, ORG_A);
    expect(all.notifications.map((n: { groupName: string }) => n.groupName)).toEqual(["Flat", "Goa trip"]);
    expect(all.unreadCount).toBe(2);
    expect(all.nextCursor).toBeNull();

    const p1 = (await call(db, "GET", "/notifications?limit=1", undefined, BOB)).data;
    expect(p1.notifications).toHaveLength(1);
    expect(p1.nextCursor).toEqual(expect.any(String));
    const p2 = (await call(db, "GET", `/notifications?limit=1&cursor=${encodeURIComponent(p1.nextCursor)}`, undefined, BOB)).data;
    expect(p2.notifications[0].id).not.toBe(p1.notifications[0].id);
    expect(p2.nextCursor).toBeNull();

    const one = await call(db, "POST", "/notifications/read", { ids: [p1.notifications[0].id] }, BOB);
    expect(one.data).toEqual({ unreadCount: 1 });
    // Someone else can't mark Bob's read.
    await call(db, "POST", "/notifications/read", { ids: [p2.notifications[0].id] }, CAT);
    expect((await inbox(db, BOB)).unreadCount).toBe(1);
    const allRead = await call(db, "POST", "/notifications/read", { all: true }, BOB);
    expect(allRead.data).toEqual({ unreadCount: 0 });
    expect((await inbox(db, BOB)).notifications.every((n: { readAt: string | null }) => n.readAt)).toBe(true);
  });

  it("clears one (a swipe), the read ones, or all — only your own", async () => {
    const { db } = d1();
    await setup(db);
    const inB = await call(db, "POST", "/groups", { name: "Flat" }, CAT, ORG_B);
    await call(db, "POST", `/groups/${inB.data.group.id}/members`, { displayName: "Bob", userId: BOB }, CAT, ORG_B);
    const [first, second] = (await inbox(db, BOB, ORG_A)).notifications;

    // Cat can't clear Bob's.
    await call(db, "POST", "/notifications/clear", { ids: [first.id] }, CAT);
    expect((await inbox(db, BOB)).notifications).toHaveLength(2);

    const swiped = await call(db, "POST", "/notifications/clear", { ids: [first.id] }, BOB);
    expect(swiped.data).toEqual({ unreadCount: 1 });
    expect((await inbox(db, BOB)).notifications.map((n: { id: string }) => n.id)).toEqual([second.id]);

    // "Clear read" leaves unread ones alone.
    await call(db, "POST", "/notifications/clear", { read: true }, BOB);
    expect((await inbox(db, BOB)).notifications).toHaveLength(1);
    await call(db, "POST", "/notifications/read", { all: true }, BOB);
    await call(db, "POST", "/notifications/clear", { read: true }, BOB);
    expect((await inbox(db, BOB)).notifications).toHaveLength(0);
    expect((await call(db, "POST", "/notifications/clear", {}, BOB)).status).toBe(422);
  });

  it("prunes rows older than 90 days on write and hides them on list", async () => {
    const { db, sqlite } = d1();
    sqlite.exec(`INSERT INTO split_notifications (id, recipient_user_id, org_id, type, title, body, created_at)
      VALUES ('ntf_old', '${BOB}', '${ORG_A}', 'reminder', 'old', 'old', '2020-01-01T00:00:00.000Z')`);
    expect((await inbox(db, BOB)).notifications).toHaveLength(0);
    await setup(db);
    expect(sqlite.prepare("SELECT id FROM split_notifications WHERE id = 'ntf_old'").get()).toBeUndefined();
  });
});

describe("SplitEco notifications: reminders", () => {
  it("sends once per pair per hour, refuses strangers, reports placeholders and opt-outs", async () => {
    const { db } = d1();
    const { group, rahul } = await setup(db);
    const sent = await call(db, "POST", "/reminders", { toUserId: BOB, groupId: group.id, amountCents: 25000, currency: "INR", note: "for dinner" });
    expect(sent.status).toBe(200);
    expect(sent.data).toEqual({ sent: true });
    expect((await inbox(db, BOB)).notifications[0]).toMatchObject({
      type: "reminder", title: "me reminded you to pay ₹250.00", body: "for dinner · Goa trip", amountCents: 25000, currency: "INR",
    });

    expect((await call(db, "POST", "/reminders", { toUserId: BOB, amountCents: 100, currency: "INR" })).status).toBe(429);
    expect((await call(db, "POST", "/reminders", { toUserId: rahul, amountCents: 100, currency: "INR" })).data).toEqual({ sent: false, reason: "placeholder" });
    expect((await call(db, "POST", "/reminders", { toUserId: "usr_stranger", amountCents: 100, currency: "INR" })).status).toBe(403);

    await call(db, "PUT", "/notification-preferences", { preferences: { reminder: false } }, CAT);
    expect((await call(db, "POST", "/reminders", { toUserId: CAT, amountCents: 100, currency: "INR" })).data).toEqual({ sent: false, reason: "disabled" });
    // Another sender is a different pair.
    expect((await call(db, "POST", "/reminders", { toUserId: BOB, amountCents: 100, currency: "INR" }, CAT)).data).toEqual({ sent: true });
  });
});
