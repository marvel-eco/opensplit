/**
 * SplitEco scan (AI photo read, provider stubbed) and bills (saved scans),
 * against in-memory SQLite with the real migrations.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildScanParams } from "../../../apps/projects-worker/src/splits/scan.js";
import { handleSplitsRoute } from "../../../apps/projects-worker/src/splits/router.js";
import { orgPublicId } from "../../../apps/projects-worker/src/ids.js";
import {
  SCAN_MODEL,
  resetScanRateLimit,
  setScanProvider,
  type AiMessage,
  type AiMessageParams,
} from "../../../apps/projects-worker/src/splits/scan.js";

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
  for (const m of ["200_opensplit_ledger", "210_opensplit_friends", "220_opensplit_settlement_comments", "230_opensplit_expense_history", "240_opensplit_payment_handles", "290_opensplit_bills", "300_opensplit_events"]) {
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

function env(db: D1Database, key: string | undefined) {
  return {
    PLATFORM_DB: db,
    ANTHROPIC_API_KEY: key,
    MEMBERSHIP_WORKER: {
      fetch: async () => Response.json({ data: { memberships: [{ orgId: ORG_UUID, role: "owner" }] } }),
    },
  } as never;
}

async function call(
  db: D1Database,
  method: string,
  path: string,
  body?: unknown,
  opts: { as?: string; key?: string | undefined } = {},
) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${ORG}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": "me@example.com" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    env(db, "key" in opts ? opts.key : "sk-test"),
    "req_test",
    { subjectId: opts.as ?? ME, subjectType: "user" },
  );
  const json = (await res.json()) as { data?: Record<string, unknown>; error?: { code: string; details?: Record<string, unknown> } };
  return { status: res.status, data: json.data as any, error: json.error }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

// A tiny valid-looking base64 JPEG head.
const IMG = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgH";

/** Stub provider answering with one tool call (or a given failure). */
function stub(input: unknown, opts: { fail?: boolean; noTool?: boolean } = {}) {
  const calls: AiMessageParams[] = [];
  setScanProvider({
    createMessage: async (params) => {
      calls.push(params);
      if (opts.fail) throw new Error("boom");
      const content = opts.noTool
        ? [{ type: "text", text: "hi", citations: null }]
        : [{ type: "text", text: JSON.stringify(input), citations: null }];
      return { content, stop_reason: "end_turn" } as unknown as AiMessage;
    },
  });
  return calls;
}

const RECEIPT = {
  kind: "receipt",
  confidence: 0.92,
  summary: "Dinner at Olive, $30.50",
  odometer: null,
  receipt: {
    merchant: "Olive",
    date: "2026-11-20",
    currency: "usd",
    items: [
      { name: "Pasta", quantity: 2, unitCents: 1000, totalCents: 2000 },
      { name: "Soda", quantity: 1, unitCents: null, totalCents: 450.4 },
      { name: "", quantity: 1, unitCents: null, totalCents: 100 },
    ],
    subtotalCents: 2500,
    taxCents: 250,
    taxLabel: "Sales tax",
    serviceCents: null,
    discountCents: -100,
    tipCents: 400,
    totalCents: 3050,
    category: "food",
  },
};

beforeEach(() => {
  resetScanRateLimit();
  setScanProvider(null);
});

describe("POST /splits/scan", () => {
  it("maps a receipt, asking for structured JSON on the requested model", async () => {
    const calls = stub(RECEIPT);
    const warned: unknown[] = [];
    const orig = console.warn;
    console.warn = (...a: unknown[]) => void warned.push(a);
    const r = await call(d1(), "POST", "/scan", { image: IMG, mediaType: "image/jpeg", hint: "receipt" });
    expect(r.status).toBe(200);
    expect(calls[0]!.model).toBe(SCAN_MODEL);
    expect(calls[0]!.tool_choice).toBeUndefined();
    expect(calls[0]!.output_config?.format?.type).toBe("json_schema");
    const scan = r.data.scan;
    expect(scan.kind).toBe("receipt");
    expect(scan.receipt.currency).toBe("USD");
    expect(scan.receipt.items).toEqual([
      { name: "Pasta", quantity: 2, unitCents: 1000, totalCents: 2000 },
      { name: "Soda", quantity: 1, unitCents: null, totalCents: 450 },
    ]);
    expect(scan.receipt.discountCents).toBe(100);
    expect(scan.receipt.totalCents).toBe(3050);
    expect(scan.odometer).toBeNull();
    // items sum 2450 != subtotal 2500: noted, not failed
    console.warn = orig;
    expect(warned.length).toBe(1);
  });

  it("maps an odometer", async () => {
    stub({ kind: "odometer", confidence: 2, receipt: null, odometer: { reading: 48213.4, unit: "mi" }, summary: "48,213 mi" });
    const r = await call(d1(), "POST", "/scan", { image: IMG, mediaType: "image/png" });
    expect(r.data.scan).toEqual({
      kind: "odometer",
      confidence: 1,
      receipt: null,
      odometer: { reading: 48213.4, unit: "mi", trips: [], vehicle: null, fuelLevelPercent: null, rangeRemaining: null, economy: null },
      summary: "48,213 mi",
    });
  });

  it("reads trip meters, the vehicle, fuel and economy — and drops what isn't valid", async () => {
    stub({
      kind: "odometer",
      confidence: 0.9,
      receipt: null,
      odometer: {
        reading: 24380,
        unit: "km",
        trips: [{ label: "TRIP A", value: 182.4 }, { label: "TRIP B", value: -5 }, { label: null, value: 1203.1 }],
        vehicle: { type: "car", make: "Maruti Suzuki", model: "Swift", fuel: "petrol" },
        fuelLevelPercent: 140,
        rangeRemaining: 310,
        economy: { value: 18.2, unit: "km/l" },
      },
      summary: "Swift at 24,380 km, trip A 182.4 km",
    });
    const o = (await call(d1(), "POST", "/scan", { image: IMG, mediaType: "image/jpeg" })).data.scan.odometer;
    expect(o.trips).toEqual([{ label: "TRIP A", value: 182.4 }, { label: null, value: 1203.1 }]);
    expect(o.vehicle).toEqual({ type: "car", make: "Maruti Suzuki", model: "Swift", fuel: "petrol" });
    expect(o.fuelLevelPercent).toBeNull(); // 140% isn't a reading
    expect(o.rangeRemaining).toBe(310);
    expect(o.economy).toEqual({ value: 18.2, unit: "km/l" });
  });

  it("accepts a photo with only a trip meter, and an empty vehicle becomes null", async () => {
    stub({
      kind: "odometer",
      confidence: 0.7,
      receipt: null,
      odometer: { reading: null, unit: "km", trips: [{ label: "TRIP", value: 42 }], vehicle: { type: null, make: null, model: null, fuel: null }, fuelLevelPercent: null, rangeRemaining: null, economy: { value: 9, unit: "furlongs" } },
      summary: "Trip 42 km",
    });
    const scan = (await call(d1(), "POST", "/scan", { image: IMG, mediaType: "image/jpeg" })).data.scan;
    expect(scan.kind).toBe("odometer");
    expect(scan.odometer).toEqual(expect.objectContaining({ reading: null, trips: [{ label: "TRIP", value: 42 }], vehicle: null, economy: null }));
    stub({ kind: "odometer", confidence: 0.5, receipt: null, odometer: { reading: null, unit: "km", trips: [], vehicle: null, fuelLevelPercent: null, rangeRemaining: null, economy: null }, summary: "" });
    expect((await call(d1(), "POST", "/scan", { image: IMG, mediaType: "image/jpeg" })).data.scan.kind).toBe("other");
  });

  it("maps other, and a receipt without payload to other", async () => {
    stub({ kind: "other", confidence: 0.3, receipt: null, odometer: null, summary: "A cat" });
    expect((await call(d1(), "POST", "/scan", { image: IMG, mediaType: "image/webp" })).data.scan.kind).toBe("other");
    stub({ kind: "receipt", confidence: 0.3, receipt: null, odometer: null, summary: "" });
    const r = await call(d1(), "POST", "/scan", { image: IMG, mediaType: "image/webp" });
    expect(r.data.scan.kind).toBe("other");
    expect(r.data.scan.summary).not.toBe("");
  });

  it("validates the body", async () => {
    stub(RECEIPT);
    const db = d1();
    expect((await call(db, "POST", "/scan", { image: `data:image/jpeg;base64,${IMG}`, mediaType: "image/jpeg" })).status).toBe(422);
    expect((await call(db, "POST", "/scan", { image: IMG, mediaType: "image/gif" })).status).toBe(422);
    expect((await call(db, "POST", "/scan", { image: IMG, mediaType: "image/jpeg", hint: "menu" })).status).toBe(422);
    expect((await call(db, "POST", "/scan", { image: "not base64!", mediaType: "image/jpeg" })).status).toBe(422);
  });

  it("answers 503 ai_unavailable without a key", async () => {
    stub(RECEIPT);
    const r = await call(d1(), "POST", "/scan", { image: IMG, mediaType: "image/jpeg" }, { key: undefined });
    expect(r.status).toBe(503);
    expect(r.error!.details!.reason).toBe("ai_unavailable");
  });

  it("rejects an image over 5 MB with 413", async () => {
    stub(RECEIPT);
    const big = "A".repeat(Math.ceil((5 * 1024 * 1024 + 3) / 3) * 4);
    expect((await call(d1(), "POST", "/scan", { image: big, mediaType: "image/jpeg" })).status).toBe(413);
  });

  it("answers 502 when the model fails or skips the tool", async () => {
    stub(RECEIPT, { fail: true });
    expect((await call(d1(), "POST", "/scan", { image: IMG, mediaType: "image/jpeg" })).status).toBe(502);
    stub(RECEIPT, { noTool: true });
    expect((await call(d1(), "POST", "/scan", { image: IMG, mediaType: "image/jpeg" })).status).toBe(502);
  });

  it("rate limits at 30 scans per person per hour", async () => {
    stub(RECEIPT);
    const orig = console.warn;
    console.warn = () => {};
    const db = d1();
    for (let i = 0; i < 30; i++) {
      expect((await call(db, "POST", "/scan", { image: IMG, mediaType: "image/jpeg" })).status).toBe(200);
    }
    const r = await call(db, "POST", "/scan", { image: IMG, mediaType: "image/jpeg" });
    expect(r.status).toBe(429);
    expect((await call(db, "POST", "/scan", { image: IMG, mediaType: "image/jpeg" }, { as: "usr_other" })).status).toBe(200);
    console.warn = orig;
  });
});

const DATA_URL = `data:image/jpeg;base64,${IMG}`;

async function makeExpense(db: D1Database) {
  const f = (await call(db, "POST", "/friends", { displayName: "Asha" })).data.friend;
  const e = await call(db, "POST", "/expenses", {
    groupId: null, description: "Dinner", amountCents: 3050, currency: "USD", splitMethod: "equal",
    paidByUserId: ME, participants: [{ userId: ME }, { userId: f.userId }],
  });
  expect(e.status).toBe(201);
  const id = e.data.expense.id as string;
  // A second real account with a share in it.
  await db.prepare(`INSERT INTO split_expense_shares (id, org_id, expense_id, user_id, owed_cents) VALUES (?, ?, ?, ?, ?)`)
    .bind("shr_bob", ORG_UUID, id, "usr_bob", 0).run();
  return id;
}

describe("bills", () => {
  it("saves, lists without image, serves the image to the owner only, and deletes", async () => {
    const db = d1();
    const saved = await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL });
    expect(saved.status).toBe(201);
    const bill = saved.data.bill;
    expect(bill).toMatchObject({ kind: "receipt", status: "pending", merchant: "Olive", totalCents: 3050, currency: "USD", date: "2026-11-20", expenseId: null, usedAt: null });
    expect(bill.id).toMatch(/^bil_/);
    expect(JSON.stringify(saved.data)).not.toContain(IMG);

    const list = await call(db, "GET", "/bills");
    expect(list.data.bills.map((b: { id: string }) => b.id)).toEqual([bill.id]);
    expect(JSON.stringify(list.data)).not.toContain(IMG);
    expect((await call(db, "GET", "/bills", undefined, { as: "usr_bob" })).data.bills).toEqual([]);
    expect((await call(db, "GET", "/bills?status=nope")).status).toBe(422);

    expect((await call(db, "GET", `/bills/${bill.id}/image`)).data.image).toBe(DATA_URL);
    expect((await call(db, "GET", `/bills/${bill.id}/image`, undefined, { as: "usr_bob" })).status).toBe(404);

    expect((await call(db, "DELETE", `/bills/${bill.id}`, undefined, { as: "usr_bob" })).status).toBe(404);
    expect((await call(db, "DELETE", `/bills/${bill.id}`)).data).toEqual({ id: bill.id });
    expect((await call(db, "GET", "/bills")).data.bills).toEqual([]);
  });

  it("validates the image and caps it at 2 MB", async () => {
    const db = d1();
    expect((await call(db, "POST", "/bills", { scan: RECEIPT, image: IMG })).status).toBe(422);
    expect((await call(db, "POST", "/bills", { scan: "x", image: DATA_URL })).status).toBe(422);
    const big = `data:image/jpeg;base64,${"A".repeat(Math.ceil((2 * 1024 * 1024 + 3) / 3) * 4)}`;
    expect((await call(db, "POST", "/bills", { scan: RECEIPT, image: big })).status).toBe(413);
  });

  it("links to an expense (used), filters by status, unlinks back to pending", async () => {
    const db = d1();
    const expenseId = await makeExpense(db);
    const bill = (await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL })).data.bill;

    expect((await call(db, "PATCH", `/bills/${bill.id}`, { expenseId: "exp_missing" })).status).toBe(404);
    expect((await call(db, "PATCH", `/bills/${bill.id}`, {})).status).toBe(422);
    expect((await call(db, "PATCH", `/bills/${bill.id}`, { expenseId }, { as: "usr_bob" })).status).toBe(404);

    const used = await call(db, "PATCH", `/bills/${bill.id}`, { expenseId });
    expect(used.data.bill).toMatchObject({ status: "used", expenseId });
    expect(used.data.bill.usedAt).toEqual(expect.any(String));
    expect((await call(db, "GET", "/bills?status=used")).data.bills).toHaveLength(1);
    expect((await call(db, "GET", "/bills?status=pending")).data.bills).toHaveLength(0);

    const back = await call(db, "PATCH", `/bills/${bill.id}`, { expenseId: null });
    expect(back.data.bill).toMatchObject({ status: "pending", expenseId: null, usedAt: null });
    expect((await call(db, "GET", "/bills?status=pending")).data.bills).toHaveLength(1);
  });

  it("deleting an expense puts its receipt back in Bills as unsplit by default", async () => {
    const db = d1();
    const expenseId = await makeExpense(db);
    const bill = (await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL })).data.bill;
    await call(db, "PATCH", `/bills/${bill.id}`, { expenseId });
    expect((await call(db, "DELETE", `/expenses/${expenseId}`)).status).toBe(200);
    const bills = (await call(db, "GET", "/bills")).data.bills;
    expect(bills).toHaveLength(1);
    expect(bills[0]).toMatchObject({ id: bill.id, status: "pending", expenseId: null, usedAt: null });
  });

  it("deleting an expense with ?receipt=delete deletes its receipt too", async () => {
    const db = d1();
    const expenseId = await makeExpense(db);
    const bill = (await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL })).data.bill;
    await call(db, "PATCH", `/bills/${bill.id}`, { expenseId });
    expect((await call(db, "DELETE", `/expenses/${expenseId}?receipt=delete`)).status).toBe(200);
    expect((await call(db, "GET", "/bills")).data.bills).toHaveLength(0);
  });

  it("refuses linking to an expense the caller isn't in", async () => {
    const db = d1();
    const expenseId = await makeExpense(db);
    const bill = (await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL }, { as: "usr_stranger" })).data.bill;
    expect((await call(db, "PATCH", `/bills/${bill.id}`, { expenseId }, { as: "usr_stranger" })).status).toBe(403);
  });

  it("shows the expense's receipt to anyone involved, not to strangers", async () => {
    const db = d1();
    const expenseId = await makeExpense(db);
    expect((await call(db, "GET", `/expenses/${expenseId}/receipt`)).data).toEqual({ bill: null, image: null });
    const bill = (await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL })).data.bill;
    await call(db, "PATCH", `/bills/${bill.id}`, { expenseId });

    const mine = await call(db, "GET", `/expenses/${expenseId}/receipt`);
    expect(mine.data.bill.id).toBe(bill.id);
    expect(mine.data.image).toBe(DATA_URL);
    const bobs = await call(db, "GET", `/expenses/${expenseId}/receipt`, undefined, { as: "usr_bob" });
    expect(bobs.status).toBe(200);
    expect(bobs.data.image).toBe(DATA_URL);
    expect((await call(db, "GET", `/expenses/${expenseId}/receipt`, undefined, { as: "usr_stranger" })).status).toBe(403);
    expect((await call(db, "GET", `/expenses/exp_missing/receipt`)).status).toBe(404);
  });
});


describe("SplitEco scan: the output schema stays within Claude's limits", () => {
  it("has no nullable / union-typed fields (the API allows at most 16 per request)", () => {
    const params = buildScanParams("aGk=", "image/jpeg", null) as unknown as { output_config: { format: { schema: unknown } } };
    let unions = 0;
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== "object") return;
      const o = node as Record<string, unknown>;
      if ("anyOf" in o || "oneOf" in o || Array.isArray(o.type)) unions += 1;
      Object.values(o).forEach(walk);
    };
    walk(params.output_config.format.schema);
    expect(unions).toBe(0);
  });

  it("reads the -1 / \"\" / \"unknown\" placeholders as missing", async () => {
    stub({
      kind: "receipt",
      confidence: 0.8,
      receipt: {
        merchant: "", date: "", currency: "INR", items: [{ name: "Tea", quantity: 1, unitCents: -1, totalCents: 2000 }],
        subtotalCents: -1, taxCents: -1, taxLabel: "", serviceCents: -1, discountCents: -1, tipCents: -1, totalCents: 2000, category: "unknown",
      },
      odometer: { reading: -1, unit: "km", trips: [], vehicle: { type: "unknown", make: "", model: "", fuel: "unknown" }, fuelLevelPercent: -1, rangeRemaining: -1, economy: { value: -1, unit: "unknown" } },
      summary: "Tea, ₹20",
    });
    const scan = (await call(d1(), "POST", "/scan", { image: IMG, mediaType: "image/jpeg" })).data.scan;
    expect(scan.kind).toBe("receipt");
    expect(scan.odometer).toBeNull();
    expect(scan.receipt).toEqual(expect.objectContaining({ merchant: null, date: null, subtotalCents: null, taxCents: null, category: null, totalCents: 2000 }));
    expect(scan.receipt.items[0].unitCents).toBeNull();
  });
});
