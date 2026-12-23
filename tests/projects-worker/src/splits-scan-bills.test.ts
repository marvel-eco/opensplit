/**
 * SplitEco scan (AI photo read, provider stubbed) and bills (saved scans),
 * against in-memory SQLite with the real migrations.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildScanParams } from "../../../apps/projects-worker/src/splits/scan.js";
import { handleSplitsRoute } from "../../../apps/projects-worker/src/splits/router.js";
import { sweepBills } from "../../../apps/projects-worker/src/splits/bill-sweep.js";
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
  for (const m of readdirSync(migrations).filter((n) => n.includes("_opensplit_")).sort()) {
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

/** Just enough of R2 for bills: put/get/delete/list, in memory. */
class FakeR2 {
  objects = new Map<string, { data: Uint8Array; type: string; uploaded: Date }>();
  /** Objects per list page, to exercise the cursor. */
  pageSize = 1000;
  async put(key: string, data: Uint8Array, opts?: { httpMetadata?: { contentType?: string } }) {
    this.objects.set(key, { data: new Uint8Array(data), type: opts?.httpMetadata?.contentType ?? "application/octet-stream", uploaded: new Date() });
    return {};
  }
  async list(opts: { prefix?: string; cursor?: string } = {}) {
    const keys = [...this.objects.keys()].filter((k) => k.startsWith(opts.prefix ?? "")).sort();
    const from = opts.cursor ? Number(opts.cursor) : 0;
    const page = keys.slice(from, from + this.pageSize);
    const truncated = from + this.pageSize < keys.length;
    return {
      objects: page.map((key) => ({ key, uploaded: this.objects.get(key)!.uploaded })),
      truncated,
      ...(truncated ? { cursor: String(from + this.pageSize) } : {}),
    };
  }
  async get(key: string) {
    const o = this.objects.get(key);
    if (!o) return null;
    return { httpMetadata: { contentType: o.type }, arrayBuffer: async () => o.data.slice().buffer };
  }
  async delete(keys: string | string[]) {
    for (const k of Array.isArray(keys) ? keys : [keys]) this.objects.delete(k);
  }
}

let bucket: FakeR2 | undefined;

function env(db: D1Database, key: string | undefined) {
  return {
    PLATFORM_DB: db,
    RECEIPTS: bucket,
    ADMIN_EMAILS: "admin@example.com",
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
  opts: { as?: string; key?: string | undefined; email?: string; headers?: Record<string, string> } = {},
) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${ORG}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": opts.email ?? "me@example.com", ...opts.headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    env(db, "key" in opts ? opts.key : "sk-test"),
    "req_test",
    { subjectId: opts.as ?? ME, subjectType: "user" },
  );
  const text = await res.text();
  const json = (text ? JSON.parse(text) : {}) as { data?: Record<string, unknown>; error?: { code: string; message?: string; details?: Record<string, unknown> } };
  return { status: res.status, headers: res.headers, data: json.data as any, error: json.error }; // eslint-disable-line @typescript-eslint/no-explicit-any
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
  bucket = undefined;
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

  it("validates the image and caps it at 1.5 MB", async () => {
    const db = d1();
    expect((await call(db, "POST", "/bills", { scan: RECEIPT, image: IMG })).status).toBe(422);
    expect((await call(db, "POST", "/bills", { scan: "x", image: DATA_URL })).status).toBe(422);
    const cap = 1.5 * 1024 * 1024;
    const atCap = `data:image/jpeg;base64,${"A".repeat((cap / 3) * 4)}`;
    expect((await call(db, "POST", "/bills", { scan: RECEIPT, image: atCap })).status).toBe(201);
    const over = `data:image/jpeg;base64,${"A".repeat((cap / 3 + 1) * 4)}`;
    const r = await call(db, "POST", "/bills", { scan: RECEIPT, image: over });
    expect(r.status).toBe(413);
    expect(r.error?.code).toBe("payload_too_large");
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

/** Another expense, for tests that already called makeExpense on this database. */
async function makeExpenseFor(db: D1Database) {
  const e = await call(db, "POST", "/expenses", {
    groupId: null, description: "Lunch", amountCents: 1200, currency: "USD", splitMethod: "equal",
    paidByUserId: ME, participants: [{ userId: ME }],
  });
  expect(e.status).toBe(201);
  return e.data.expense.id as string;
}

describe("receipt storage (R2 and the 250 MB allowance)", () => {
  const MB = 1024 * 1024;
  const IMG_BYTES = (IMG.length / 4) * 3;

  it("stores new photos in R2, keeps D1 small, and serves them with cache headers", async () => {
    bucket = new FakeR2();
    const db = d1();
    const bill = (await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL })).data.bill;
    const row = await db.prepare(`SELECT image, image_key, image_bytes FROM split_bills WHERE id = ?`).bind(bill.id).first<Row>();
    expect(row).toEqual({ image: "", image_key: `bills/${ME}/${bill.id}`, image_bytes: IMG_BYTES });
    expect(bucket.objects.get(`bills/${ME}/${bill.id}`)?.type).toBe("image/jpeg");

    const img = await call(db, "GET", `/bills/${bill.id}/image`);
    expect(img.data.image).toBe(DATA_URL);
    expect(img.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    const etag = img.headers.get("etag")!;
    expect((await call(db, "GET", `/bills/${bill.id}/image`, undefined, { headers: { "if-none-match": etag } })).status).toBe(304);
    expect((await call(db, "GET", `/bills/${bill.id}/image`, undefined, { as: "usr_bob" })).status).toBe(404);

    await call(db, "DELETE", `/bills/${bill.id}`);
    expect(bucket.objects.size).toBe(0);
  });

  it("reports usage and refuses a photo past 250 MB with 413 quota_exceeded", async () => {
    bucket = new FakeR2();
    const db = d1();
    const empty = await call(db, "GET", "/bills/usage");
    // RS-5 added scans and the expiry setting beside these.
    expect(empty.data).toMatchObject({ usedBytes: 0, limitBytes: 250 * MB, count: 0 });

    await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL });
    expect((await call(db, "GET", "/bills/usage")).data).toMatchObject({ usedBytes: IMG_BYTES, limitBytes: 250 * MB, count: 1 });
    expect((await call(db, "GET", "/bills/usage", undefined, { as: "usr_bob" })).data.usedBytes).toBe(0);

    // Fill the allowance to just under the limit.
    await db.prepare(`UPDATE split_bills SET image_bytes = ? WHERE owner_user_id = ?`).bind(250 * MB - 10, ME).run();
    const full = await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL });
    expect(full.status).toBe(413);
    expect(full.error?.code).toBe("quota_exceeded");
    expect(full.error?.message).toContain("250 MB");
    expect(bucket.objects.size).toBe(1);
    // Someone else still has room.
    expect((await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL }, { as: "usr_bob" })).status).toBe(201);
  });

  it("deletes the photo with its expense when asked, and keeps it when not", async () => {
    bucket = new FakeR2();
    const db = d1();
    const expenseId = await makeExpense(db);
    const bill = (await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL })).data.bill;
    await call(db, "PATCH", `/bills/${bill.id}`, { expenseId });
    expect((await call(db, "GET", `/expenses/${expenseId}/receipt`)).data.image).toBe(DATA_URL);
    expect((await call(db, "DELETE", `/expenses/${expenseId}?receipt=delete`)).status).toBeLessThan(300);
    expect(bucket.objects.size).toBe(0);
    expect((await call(db, "GET", "/bills/usage")).data.usedBytes).toBe(0);
  });

  it("moves photos saved in D1 to R2 (admin only, idempotent)", async () => {
    const db = d1();
    // Saved before R2: no bucket bound.
    const a = (await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL })).data.bill;
    const b = (await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL }, { as: "usr_bob" })).data.bill;
    expect((await db.prepare(`SELECT image FROM split_bills WHERE id = ?`).bind(a.id).first<Row>())!.image).toBe(DATA_URL);

    bucket = new FakeR2();
    expect((await call(db, "POST", "/admin/bills/move-to-r2")).status).toBe(404);
    const admin = { email: "admin@example.com" };
    const first = await call(db, "POST", "/admin/bills/move-to-r2?limit=1", undefined, admin);
    expect(first.data).toEqual({ moved: 1, skipped: 0, remaining: 1 });
    expect((await call(db, "POST", "/admin/bills/move-to-r2", undefined, admin)).data).toEqual({ moved: 1, skipped: 0, remaining: 0 });
    expect((await call(db, "POST", "/admin/bills/move-to-r2", undefined, admin)).data).toEqual({ moved: 0, skipped: 0, remaining: 0 });

    expect(bucket.objects.has(`bills/${ME}/${a.id}`)).toBe(true);
    expect(bucket.objects.has(`bills/usr_bob/${b.id}`)).toBe(true);
    const rows = await db.prepare(`SELECT image, image_bytes FROM split_bills`).all<Row>();
    expect(rows.results).toEqual([{ image: "", image_bytes: IMG_BYTES }, { image: "", image_bytes: IMG_BYTES }]);
    expect((await call(db, "GET", `/bills/${a.id}/image`)).data.image).toBe(DATA_URL);
  });

  it("removes every photo when the account is forgotten", async () => {
    bucket = new FakeR2();
    const db = d1();
    await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL });
    await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL });
    await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL }, { as: "usr_bob" });
    await call(db, "POST", "/account/forget");
    expect([...bucket.objects.keys()].every((k) => k.startsWith("bills/usr_bob/"))).toBe(true);
    expect(bucket.objects.size).toBe(1);
  });
});

describe("RS-5: 100 scans a day", () => {
  const scan = (db: D1Database, as?: string) => call(db, "POST", "/scan", { image: IMG, mediaType: "image/jpeg" }, as ? { as } : {});
  const today = () => new Date().toISOString().slice(0, 10);
  const seed = (db: D1Database, day: string, scans: number, user = ME) =>
    db.prepare(`INSERT INTO split_scan_counts (user_id, day, scans) VALUES (?, ?, ?)`).bind(user, day, scans).run();

  it("lets the 100th through and refuses the 101st, without calling the model", async () => {
    const calls = stub(RECEIPT);
    const db = d1();
    await seed(db, today(), 99);
    expect((await scan(db)).status).toBe(200);
    const refused = await scan(db);
    expect(refused.status).toBe(429);
    expect(refused.error?.code).toBe("rate_limited");
    expect(refused.error?.message).toMatch(/100 scans today/);
    expect(refused.error?.details).toMatchObject({ limit: 100, window: "day" });
    expect(calls).toHaveLength(1);
    // Someone else's day is their own.
    expect((await scan(db, "usr_other")).status).toBe(200);
  });

  it("starts over on a new day", async () => {
    stub(RECEIPT);
    const db = d1();
    await seed(db, "2020-01-01", 500);
    expect((await scan(db)).status).toBe(200);
    expect(await db.prepare(`SELECT day, scans FROM split_scan_counts WHERE user_id = ?`).bind(ME).first<Row>()).toEqual({ day: today(), scans: 1 });
  });

  it("shows today's scans in usage, never more than the limit", async () => {
    stub(RECEIPT);
    const db = d1();
    expect((await call(db, "GET", "/bills/usage")).data).toMatchObject({ scansToday: 0, scanDailyLimit: 100 });
    await scan(db);
    await scan(db);
    expect((await call(db, "GET", "/bills/usage")).data.scansToday).toBe(2);
    await db.prepare(`UPDATE split_scan_counts SET scans = 140 WHERE user_id = ?`).bind(ME).run();
    expect((await call(db, "GET", "/bills/usage")).data.scansToday).toBe(100);
  });

  it("still scans when the table isn't there yet (worker deployed before the migration)", async () => {
    stub(RECEIPT);
    const orig = console.warn;
    console.warn = () => {};
    const db = d1();
    await db.prepare(`DROP TABLE split_scan_counts`).run();
    expect((await scan(db)).status).toBe(200);
    expect((await call(db, "GET", "/bills/usage")).data.scansToday).toBe(0);
    console.warn = orig;
  });
});

describe("RS-5: unsplit bills expire after 90 days", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const NOW = new Date("2026-12-23T21:17:00.000Z");
  const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
  const save = async (db: D1Database, as?: string) =>
    (await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL }, as ? { as } : {})).data.bill.id as string;
  const age = (db: D1Database, id: string, days: number) =>
    db.prepare(`UPDATE split_bills SET created_at = ? WHERE id = ?`).bind(ago(days), id).run();
  const exists = async (db: D1Database, id: string) => !!(await db.prepare(`SELECT id FROM split_bills WHERE id = ?`).bind(id).first<Row>());
  const sweep = (db: D1Database, at = NOW) => sweepBills(db, bucket as never, at);

  it("is on by default, can be turned off, and validates", async () => {
    const db = d1();
    expect((await call(db, "GET", "/bills/usage")).data).toMatchObject({ expirePending: true, expiryDays: 90 });
    expect((await call(db, "PUT", "/bills/settings", { expirePending: "no" })).status).toBe(422);
    expect((await call(db, "PUT", "/bills/settings", { expirePending: false })).data).toEqual({ expirePending: false });
    expect((await call(db, "GET", "/bills/usage")).data.expirePending).toBe(false);
    expect((await call(db, "PUT", "/bills/settings", { expirePending: true })).data).toEqual({ expirePending: true });
    expect((await call(db, "GET", "/bills/usage", undefined, { as: "usr_bob" })).data.expirePending).toBe(true);
  });

  it("lists when each unsplit bill goes: none for split bills, none with expiry off", async () => {
    const db = d1();
    const pending = await save(db);
    const split = await save(db);
    await call(db, "PATCH", `/bills/${split}`, { expenseId: await makeExpense(db) });
    const list = (await call(db, "GET", "/bills")).data.bills as Array<{ id: string; createdAt: string; expiresAt: string | null }>;
    const p = list.find((b) => b.id === pending)!;
    expect(new Date(p.expiresAt!).getTime() - new Date(p.createdAt).getTime()).toBe(90 * DAY);
    expect(list.find((b) => b.id === split)!.expiresAt).toBeNull();
    await call(db, "PUT", "/bills/settings", { expirePending: false });
    expect(((await call(db, "GET", "/bills")).data.bills as Array<{ expiresAt: string | null }>).every((b) => b.expiresAt === null)).toBe(true);
  });

  it("warns once, 7 days ahead, and deletes only after that", async () => {
    bucket = new FakeR2();
    const db = d1();
    const young = await save(db);
    const old = await save(db);
    await age(db, young, 60);
    await age(db, old, 84);

    expect(await sweep(db)).toMatchObject({ warned: 1, expired: 0 });
    const inbox = (await call(db, "GET", "/notifications")).data.notifications as Array<{ type: string; title: string; body: string }>;
    expect(inbox.map((n) => n.type)).toEqual(["bill_expiring"]);
    expect(inbox[0]!.body).toMatch(/from Olive will be deleted on 30 Dec/);
    // The same day again: nobody is told twice, nothing goes.
    expect(await sweep(db)).toMatchObject({ warned: 0, expired: 0 });

    // Day 89: warned 5 days ago, not yet 90 days old.
    expect(await sweep(db, new Date(NOW.getTime() + 5 * DAY))).toMatchObject({ expired: 0 });
    // Day 91: 90 days old and warned 7 days ago.
    expect(await sweep(db, new Date(NOW.getTime() + 7 * DAY))).toMatchObject({ expired: 1 });
    expect(await exists(db, old)).toBe(false);
    expect(await exists(db, young)).toBe(true);
    expect([...bucket.objects.keys()]).toEqual([`bills/${ME}/${young}`]);
  });

  it("gives a bill that is already long past 90 days its full week of notice", async () => {
    const db = d1();
    const ancient = await save(db);
    await age(db, ancient, 400);
    expect(await sweep(db)).toMatchObject({ warned: 1, expired: 0 });
    expect(await sweep(db, new Date(NOW.getTime() + 6 * DAY))).toMatchObject({ expired: 0 });
    const list = (await call(db, "GET", "/bills")).data.bills as Array<{ expiresAt: string }>;
    expect(list[0]!.expiresAt).toBe(new Date(NOW.getTime() + 7 * DAY).toISOString());
    expect(await sweep(db, new Date(NOW.getTime() + 7 * DAY))).toMatchObject({ expired: 1 });
  });

  it("sends one notice for several bills", async () => {
    const db = d1();
    for (let i = 0; i < 3; i++) await age(db, await save(db), 85 + i);
    expect(await sweep(db)).toMatchObject({ warned: 3 });
    const inbox = (await call(db, "GET", "/notifications")).data.notifications as Array<{ body: string }>;
    expect(inbox).toHaveLength(1);
    expect(inbox[0]!.body).toMatch(/^3 unsplit bills will be deleted from/);
  });

  it("leaves a person who turned expiry off alone, and starts the notice again when they turn it back on", async () => {
    const db = d1();
    const mine = await save(db);
    const bobs = await save(db, "usr_bob");
    await age(db, mine, 200);
    await age(db, bobs, 200);
    await call(db, "PUT", "/bills/settings", { expirePending: false });
    expect(await sweep(db)).toMatchObject({ warned: 1 }); // Bob only
    expect(await sweep(db, new Date(NOW.getTime() + 30 * DAY))).toMatchObject({ expired: 1 });
    expect(await exists(db, mine)).toBe(true);
    expect(await exists(db, bobs)).toBe(false);

    // Warned, then off, then on again: the old warning doesn't count.
    await db.prepare(`UPDATE split_bills SET expiry_warned_at = ? WHERE id = ?`).bind(ago(30), mine).run();
    await call(db, "PUT", "/bills/settings", { expirePending: true });
    expect(await sweep(db)).toMatchObject({ warned: 1, expired: 0 });
    expect(await exists(db, mine)).toBe(true);
  });

  it("never touches a split bill, and counts from when a bill became unsplit again", async () => {
    const db = d1();
    const bill = await save(db);
    const expenseId = await makeExpense(db);
    await call(db, "PATCH", `/bills/${bill}`, { expenseId });
    await age(db, bill, 300);
    expect(await sweep(db)).toMatchObject({ warned: 0, expired: 0 });

    // Unlinked today: scanned 300 days ago, but unsplit only since now.
    await call(db, "PATCH", `/bills/${bill}`, { expenseId: null });
    expect(await sweep(db, new Date())).toMatchObject({ warned: 0, expired: 0 });
    const row = await db.prepare(`SELECT pending_since FROM split_bills WHERE id = ?`).bind(bill).first<Row>();
    expect(typeof row!.pending_since).toBe("string");

    // The same when its expense is deleted and the receipt comes back to Bills.
    const other = await save(db);
    const second = await makeExpenseFor(db);
    await call(db, "PATCH", `/bills/${other}`, { expenseId: second });
    await age(db, other, 300);
    await call(db, "DELETE", `/expenses/${second}`);
    expect(await sweep(db, new Date())).toMatchObject({ warned: 0, expired: 0 });
  });

  it("forgets the settings and the scan count with the account", async () => {
    stub(RECEIPT);
    const db = d1();
    await call(db, "POST", "/scan", { image: IMG, mediaType: "image/jpeg" });
    await call(db, "PUT", "/bills/settings", { expirePending: false });
    await call(db, "POST", "/account/forget");
    expect(await db.prepare(`SELECT COUNT(*) AS n FROM split_scan_counts`).first<Row>()).toEqual({ n: 0 });
    expect(await db.prepare(`SELECT COUNT(*) AS n FROM split_bill_settings`).first<Row>()).toEqual({ n: 0 });
  });
});

describe("RS-5: the daily sweep of orphaned photos", () => {
  const NOW = new Date();
  const HOUR = 60 * 60 * 1000;

  it("deletes photos with no bill once they are a day old, and nothing else", async () => {
    bucket = new FakeR2();
    const db = d1();
    const kept = (await call(db, "POST", "/bills", { scan: RECEIPT, image: DATA_URL })).data.bill.id as string;
    await bucket.put("bills/usr_me/bil_orphan_old", new Uint8Array([1]));
    await bucket.put("bills/usr_me/bil_orphan_new", new Uint8Array([1]));
    await bucket.put("other/untouched", new Uint8Array([1]));
    for (const key of [`bills/${ME}/${kept}`, "bills/usr_me/bil_orphan_old", "other/untouched"]) {
      bucket.objects.get(key)!.uploaded = new Date(NOW.getTime() - 48 * HOUR);
    }
    // Small pages, so the cursor is followed.
    bucket.pageSize = 2;
    expect(await sweepBills(db, bucket as never, NOW)).toMatchObject({ listed: 3, orphans: 1, truncated: false });
    expect([...bucket.objects.keys()].sort()).toEqual(["bills/usr_me/bil_orphan_new", `bills/${ME}/${kept}`, "other/untouched"].sort());
  });

  it("does nothing without a bucket", async () => {
    expect(await sweepBills(d1(), undefined, NOW)).toEqual({ expired: 0, warned: 0, listed: 0, orphans: 0, truncated: false });
  });
});
