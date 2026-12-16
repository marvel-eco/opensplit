/**
 * People with no account yet (epic phone-sign-in, PS-9): link a friend who has
 * an account, or bind a number so whoever verifies it joins as that person.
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

function d1(withPlaceholderPhones = true): { db: D1Database; sqlite: SqliteDb } {
  const sqlite = new DatabaseSync(":memory:");
  const list = [
    "200_opensplit_ledger",
    "210_opensplit_friends",
    "220_opensplit_settlement_comments",
    "230_opensplit_expense_history",
    "240_opensplit_payment_handles",
    "300_opensplit_events",
    "350_opensplit_open_splits",
    "360_opensplit_expense_source",
    "280_opensplit_notifications",
    "310_opensplit_push",
    "370_opensplit_native_push",
    "380_opensplit_phone_numbers",
    ...(withPlaceholderPhones ? ["390_opensplit_placeholder_phones"] : []),
  ];
  for (const m of list) sqlite.exec(readFileSync(join(migrations, m, "up.sql"), "utf8"));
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
    batch: async (stmts: Array<{ all: () => Promise<unknown> }>) => {
      const out: unknown[] = [];
      for (const s of stmts) out.push(await s.all());
      return out;
    },
  } as unknown as D1Database;
  return { db, sqlite };
}

const ORG = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const ME = "usr_me";
const BOB = "usr_bob";
const STRANGER = "usr_stranger";
const GROUP = "grp_trip";
const ASHA = "frn_asha";

async function call(db: D1Database, method: string, path: string, body?: unknown, as = ME) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${orgPublicId(ORG)}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": `${as.slice(4)}@example.com` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    {
      PLATFORM_DB: db,
      MEMBERSHIP_WORKER: { fetch: async () => Response.json({ data: { memberships: [{ orgId: ORG, role: "owner" }] } }) },
    } as never,
    "req_test",
    { subjectId: as, subjectType: "user" },
  );
  return { status: res.status, ...((await res.json()) as { data?: never; error?: { code: string } }) };
}

/** A trip imported from Splitwise: you, and Asha who has no account. */
function seed(sqlite: SqliteDb) {
  sqlite
    .prepare(`INSERT INTO split_groups (id, org_id, name, invite_code, created_by) VALUES (?, ?, 'Goa', 'code1', ?)`)
    .run(GROUP, ORG, ME);
  const member = sqlite.prepare(`INSERT INTO split_group_members (id, org_id, group_id, user_id, display_name) VALUES (?, ?, ?, ?, ?)`);
  member.run("m1", ORG, GROUP, ME, "Me");
  member.run("m2", ORG, GROUP, ASHA, "Asha");
}

const membersOf = (sqlite: SqliteDb) =>
  (sqlite.prepare(`SELECT user_id FROM split_group_members WHERE group_id = ? ORDER BY id`).all(GROUP) as Array<{ user_id: string }>).map(
    (r) => r.user_id,
  );

const verify = (sqlite: SqliteDb, user: string, e164: string) =>
  sqlite
    .prepare(`INSERT INTO split_phone_numbers (user_id, e164, phone_hash, findable, verified_at, updated_at) VALUES (?, ?, 'h', 1, 'now', 'now')`)
    .run(user, e164);

describe("people with no account yet (PS-9)", () => {
  it("lists them, with any number waiting for them", async () => {
    const { db, sqlite } = d1();
    seed(sqlite);
    const r = await call(db, "GET", `/groups/${GROUP}/people`);
    expect(r.data).toEqual({ people: [{ userId: ASHA, displayName: "Asha", avatarColor: "#1CC29F", phone: null }] });
  });

  it("waits for a number, and whoever verifies it becomes that person", async () => {
    const { db, sqlite } = d1();
    seed(sqlite);
    const bound = await call(db, "PUT", `/groups/${GROUP}/people/${ASHA}/phone`, { phone: "98765 43210" });
    expect(bound.data).toMatchObject({ status: "waiting", userId: null });
    expect((await call(db, "GET", `/groups/${GROUP}/people`)).data).toMatchObject({ people: [{ userId: ASHA, phone: expect.stringContaining("+91") }] });

    // Bob signs up with that number; the app reads his phone right after.
    verify(sqlite, BOB, "+919876543210");
    await call(db, "GET", "/phone", undefined, BOB);
    expect(membersOf(sqlite)).toEqual([ME, BOB]);
    expect(sqlite.prepare(`SELECT COUNT(*) AS n FROM split_placeholder_phones`).get()).toEqual({ n: 0 });
  });

  it("joins at once when someone already has the number verified", async () => {
    const { db, sqlite } = d1();
    seed(sqlite);
    verify(sqlite, BOB, "+919876543210");
    const r = await call(db, "PUT", `/groups/${GROUP}/people/${ASHA}/phone`, { phone: "+91 98765 43210" });
    expect(r.data).toMatchObject({ status: "joined", userId: BOB });
    expect(membersOf(sqlite)).toEqual([ME, BOB]);
  });

  it("links a friend who has an account, and only a friend you know", async () => {
    const { db, sqlite } = d1();
    seed(sqlite);
    expect((await call(db, "POST", `/groups/${GROUP}/people/${ASHA}/friend`, { friendUserId: STRANGER })).status).toBe(403);
    sqlite.prepare(`INSERT INTO split_friends (id, org_id, user_id, display_name) VALUES ('f1', ?, ?, 'Bob')`).run(ORG, BOB);
    const r = await call(db, "POST", `/groups/${GROUP}/people/${ASHA}/friend`, { friendUserId: BOB });
    expect(r.data).toEqual({ userId: BOB });
    expect(membersOf(sqlite)).toEqual([ME, BOB]);
  });

  it("refuses your own number, a real account, someone outside the group, and a bad number", async () => {
    const { db, sqlite } = d1();
    seed(sqlite);
    verify(sqlite, ME, "+919800000001");
    expect((await call(db, "PUT", `/groups/${GROUP}/people/${ASHA}/phone`, { phone: "+919800000001" })).status).toBe(400);
    expect((await call(db, "PUT", `/groups/${GROUP}/people/${ME}/phone`, { phone: "+919800000002" })).status).toBe(403);
    expect((await call(db, "PUT", `/groups/${GROUP}/people/${ASHA}/phone`, { phone: "+919800000002" }, STRANGER)).status).toBe(404);
    expect((await call(db, "PUT", `/groups/${GROUP}/people/${ASHA}/phone`, { phone: "12" })).status).toBe(400);
  });

  it("can forget a number", async () => {
    const { db, sqlite } = d1();
    seed(sqlite);
    await call(db, "PUT", `/groups/${GROUP}/people/${ASHA}/phone`, { phone: "98765 43210" });
    await call(db, "DELETE", `/groups/${GROUP}/people/${ASHA}/phone`);
    expect((await call(db, "GET", `/groups/${GROUP}/people`)).data).toMatchObject({ people: [{ phone: null }] });
  });

  it("copes before migration 390 has run", async () => {
    const { db, sqlite } = d1(false);
    seed(sqlite);
    expect((await call(db, "GET", `/groups/${GROUP}/people`)).status).toBe(200);
    expect((await call(db, "GET", "/phone", undefined, BOB)).status).toBe(200);
    expect((await call(db, "PUT", `/groups/${GROUP}/people/${ASHA}/phone`, { phone: "98765 43210" })).status).toBe(503);
  });
});
