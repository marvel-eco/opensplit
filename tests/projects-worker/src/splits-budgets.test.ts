/**
 * SplitEco budgets (BG-2): GET, PUT and DELETE /budgets, against in-memory
 * SQLite with the real migrations.
 */
import { readdirSync, readFileSync } from "node:fs";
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

/** Just enough of D1 for the splits router. `without` leaves a migration out, as on a worker deployed ahead of it. */
function d1(without?: string): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  for (const m of readdirSync(migrations).filter((n) => n.includes("_opensplit_") && n !== without).sort()) {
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
    batch: async (list: Array<{ all: () => Promise<unknown> }>) => {
      const out: unknown[] = [];
      for (const s of list) out.push(await s.all());
      return out;
    },
  } as unknown as D1Database;
}

const ORG_UUID = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const OTHER_ORG_UUID = "0a1b2c3d-4e5f-4a6b-8c7d-9e8f7a6b5c4d";
const ME = "usr_me";
const BOB = "usr_bob";

async function call(db: D1Database, method: string, path: string, body?: unknown, opts: { as?: string; org?: string } = {}) {
  const org = opts.org ?? ORG_UUID;
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${orgPublicId(org)}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": "me@example.com" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    {
      PLATFORM_DB: db,
      MEMBERSHIP_WORKER: { fetch: async () => Response.json({ data: { memberships: [{ orgId: org, role: "owner" }] } }) },
    } as never,
    "req_test",
    { subjectId: opts.as ?? ME, subjectType: "user" },
  );
  const text = await res.text();
  const json = (text ? JSON.parse(text) : {}) as { data?: Record<string, unknown>; error?: { code: string; details?: { fields?: Record<string, string[]> } } };
  return { status: res.status, data: json.data as any, error: json.error }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const DINING = { category: "food", currency: "INR", limitCents: 600_000 };
const list = async (db: D1Database, opts: { as?: string; org?: string } = {}) =>
  ((await call(db, "GET", "/budgets", undefined, opts)).data.budgets as Array<{ category: string; currency: string; limitCents: number }>).map(
    (b) => `${b.category} ${b.currency} ${b.limitCents}`,
  );

describe("budgets", () => {
  it("starts empty, then sets, changes and removes a budget", async () => {
    const db = d1();
    expect((await call(db, "GET", "/budgets")).data).toEqual({ budgets: [], ready: true });

    const set = await call(db, "PUT", "/budgets", DINING);
    expect(set.status).toBe(200);
    expect(set.data.budget).toMatchObject(DINING);
    expect(typeof set.data.budget.updatedAt).toBe("string");
    expect(await list(db)).toEqual(["food INR 600000"]);

    // Setting the same category and currency again changes the one budget.
    await call(db, "PUT", "/budgets", { ...DINING, limitCents: 750_000 });
    expect(await list(db)).toEqual(["food INR 750000"]);

    expect((await call(db, "DELETE", "/budgets?category=food&currency=INR")).data).toEqual({ deleted: true });
    expect(await list(db)).toEqual([]);
    // Removing one that isn't there is not an error.
    const again = await call(db, "DELETE", "/budgets?category=food&currency=INR");
    expect(again.status).toBe(200);
    expect(again.data).toEqual({ deleted: false });
  });

  it("keeps one budget per category and currency, plus one for everything", async () => {
    const db = d1();
    await call(db, "PUT", "/budgets", DINING);
    await call(db, "PUT", "/budgets", { category: "all", currency: "INR", limitCents: 4_000_000 });
    await call(db, "PUT", "/budgets", { category: "food", currency: "usd", limitCents: 20_000 });
    expect(await list(db)).toEqual(["all INR 4000000", "food INR 600000", "food USD 20000"]);
    // Removing one leaves the others.
    await call(db, "DELETE", "/budgets?category=food&currency=inr");
    expect(await list(db)).toEqual(["all INR 4000000", "food USD 20000"]);
  });

  it("is the caller's own: nobody else sees, changes or removes it, and it follows them across orgs", async () => {
    const db = d1();
    await call(db, "PUT", "/budgets", DINING);
    expect(await list(db, { as: BOB })).toEqual([]);

    // Bob's budget for the same category is a separate row.
    await call(db, "PUT", "/budgets", { ...DINING, limitCents: 100 }, { as: BOB });
    expect(await list(db)).toEqual(["food INR 600000"]);
    expect(await list(db, { as: BOB })).toEqual(["food INR 100"]);

    // Bob removing his leaves mine.
    expect((await call(db, "DELETE", "/budgets?category=food&currency=INR", undefined, { as: BOB })).data).toEqual({ deleted: true });
    expect(await list(db)).toEqual(["food INR 600000"]);
    expect(await list(db, { as: BOB })).toEqual([]);

    // The same budgets whichever org I'm looking at.
    expect(await list(db, { org: OTHER_ORG_UUID })).toEqual(["food INR 600000"]);
  });

  it("validates the category, the currency and the limit", async () => {
    const db = d1();
    const bad = async (body: unknown) => {
      const res = await call(db, "PUT", "/budgets", body);
      expect(res.status).toBe(422);
      return Object.keys(res.error!.details!.fields!);
    };
    expect(await bad({ ...DINING, category: "rent" })).toEqual(["category"]);
    expect(await bad({ ...DINING, category: undefined })).toEqual(["category"]);
    expect(await bad({ ...DINING, currency: "RUPEES" })).toEqual(["currency"]);
    expect(await bad({ ...DINING, currency: "₹" })).toEqual(["currency"]);
    expect(await bad({ ...DINING, limitCents: 0 })).toEqual(["limitCents"]);
    expect(await bad({ ...DINING, limitCents: -5 })).toEqual(["limitCents"]);
    expect(await bad({ ...DINING, limitCents: 10.5 })).toEqual(["limitCents"]);
    expect(await bad({ ...DINING, limitCents: "6000" })).toEqual(["limitCents"]);
    expect(await bad({ ...DINING, limitCents: 100_000_000_001 })).toEqual(["limitCents"]);
    expect(await bad({})).toEqual(["category", "currency", "limitCents"]);
    expect(await bad([1])).toEqual(["category", "currency", "limitCents"]);
    expect(await list(db)).toEqual([]);

    // Both ends of the range are allowed.
    expect((await call(db, "PUT", "/budgets", { ...DINING, limitCents: 1 })).status).toBe(200);
    expect((await call(db, "PUT", "/budgets", { category: "all", currency: "INR", limitCents: 100_000_000_000 })).status).toBe(200);
    expect(await list(db)).toEqual(["all INR 100000000000", "food INR 1"]);

    expect((await call(db, "DELETE", "/budgets?category=rent&currency=INR")).status).toBe(422);
    expect((await call(db, "DELETE", "/budgets?category=food")).status).toBe(422);
    expect((await call(db, "POST", "/budgets", DINING)).status).toBe(405);
  });

  it("before migration 440: lists none instead of failing, and says a write must wait", async () => {
    const db = d1("440_opensplit_budgets");
    const res = await call(db, "GET", "/budgets");
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ budgets: [], ready: false });
    expect((await call(db, "PUT", "/budgets", DINING)).status).toBe(503);
    expect((await call(db, "DELETE", "/budgets?category=food&currency=INR")).status).toBe(503);
  });

  it("deleting the account removes the person's budgets and nobody else's", async () => {
    const db = d1();
    await call(db, "PUT", "/budgets", DINING);
    await call(db, "PUT", "/budgets", DINING, { as: BOB });
    expect((await call(db, "POST", "/account/forget")).status).toBe(200);
    expect(await list(db)).toEqual([]);
    expect(await list(db, { as: BOB })).toEqual(["food INR 600000"]);
  });

  it("before migration 440: deleting the account still works", async () => {
    const db = d1("440_opensplit_budgets");
    expect((await call(db, "POST", "/account/forget")).status).toBe(200);
  });
});
