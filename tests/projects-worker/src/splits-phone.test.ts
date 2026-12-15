/**
 * SplitEco phone numbers (epic mobile-apps, MB-11): a 6-digit code sent over
 * WhatsApp through the Evolution API adapter, typed back to verify; the
 * findable switch; rate limits; moving a number between accounts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { handleSplitsRoute } from "../../../apps/projects-worker/src/splits/router.js";
import { orgPublicId } from "../../../apps/projects-worker/src/ids.js";
import { resetFirebaseKeyCache } from "../../../apps/projects-worker/src/splits/firebase-phone.js";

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
    "310_opensplit_push",
    "370_opensplit_native_push",
    "380_opensplit_phone_numbers",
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

const ORG = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const ME = "usr_me";
const BOB = "usr_bob";
const WA = { EVOLUTION_API_URL: "https://wa.example.com/", EVOLUTION_API_KEY: "evo-key", EVOLUTION_INSTANCE: "spliteco" };

async function call(db: D1Database, wa: boolean, method: string, path: string, body?: unknown, as = ME, extra: Record<string, string> = {}) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${orgPublicId(ORG)}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": `${as.slice(4)}@example.com` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    {
      PLATFORM_DB: db,
      ...(wa ? WA : {}),
      ...extra,
      MEMBERSHIP_WORKER: { fetch: async () => Response.json({ data: { memberships: [{ orgId: ORG, role: "owner" }] } }) },
    } as never,
    "req_test",
    { subjectId: as, subjectType: "user" },
  );
  const json = (await res.json()) as { data?: any; error?: { code: string; message: string } }; // eslint-disable-line @typescript-eslint/no-explicit-any
  return { status: res.status, data: json.data, error: json.error };
}

/** Evolution stand-in: records each send and hands back the code in it. */
function fakeEvolution(status = 201) {
  const sent: Array<{ url: string; apikey: string | null; number: string; text: string }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const b = JSON.parse(String(init?.body));
    sent.push({ url: String(input), apikey: new Headers(init?.headers).get("apikey"), number: b.number, text: b.text });
    return Response.json({ key: { id: "x" } }, { status });
  }) as typeof fetch;
  return { sent, code: () => sent[sent.length - 1]!.text.match(/\b(\d{6})\b/)![1]! };
}

/** Let the 30s resend wait pass. */
function age(sqlite: SqliteDb, user: string, seconds: number) {
  sqlite.prepare(`UPDATE split_phone_codes SET last_sent_at = ? WHERE user_id = ?`).run(new Date(Date.now() - seconds * 1000).toISOString(), user);
}

describe("SplitEco: phone numbers over WhatsApp (MB-11)", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("is unavailable until the Evolution gateway is configured", async () => {
    const { db } = d1();
    expect((await call(db, false, "GET", "/phone")).data).toEqual({ phone: null, available: false, methods: [], firebase: null });
    const r = await call(db, false, "POST", "/phone/start", { phone: "9876543210" });
    expect(r.status).toBe(503);
    expect(r.error?.code).toBe("whatsapp_unavailable");
    expect((await call(db, true, "GET", "/phone")).data).toMatchObject({ available: true, methods: ["whatsapp"], firebase: null });
  });

  it("sends a code through Evolution, verifies it, and stores the number hashed and findable", async () => {
    const { db, sqlite } = d1();
    const wa = fakeEvolution();
    const start = await call(db, true, "POST", "/phone/start", { phone: "098765 43210" });
    expect(start.status).toBe(201);
    expect(start.data).toEqual({ sentTo: "+91 98•••••210", expiresInSeconds: 600, resendInSeconds: 30 });
    expect(wa.sent).toHaveLength(1);
    expect(wa.sent[0]).toMatchObject({ url: "https://wa.example.com/message/sendText/spliteco", apikey: "evo-key", number: "919876543210" });
    expect(sqlite.prepare(`SELECT code_hash FROM split_phone_codes`).get()).not.toEqual({ code_hash: wa.code() });

    const wrong = await call(db, true, "POST", "/phone/verify", { code: wa.code() === "000000" ? "111111" : "000000" });
    expect(wrong.status).toBe(422);
    const ok = await call(db, true, "POST", "/phone/verify", { code: wa.code() });
    expect(ok.status).toBe(200);
    expect(ok.data.phone).toMatchObject({ e164: "+919876543210", findable: true });
    const row = sqlite.prepare(`SELECT e164, phone_hash, findable FROM split_phone_numbers`).get() as Record<string, unknown>;
    const expected = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("+919876543210"))).toString("hex");
    expect(row).toEqual({ e164: "+919876543210", phone_hash: expected, findable: 1 });
    expect(sqlite.prepare(`SELECT COUNT(*) AS n FROM split_phone_codes`).get()).toEqual({ n: 0 });

    expect((await call(db, true, "PATCH", "/phone", { findable: false })).data.phone.findable).toBe(false);
    expect((await call(db, true, "GET", "/phone")).data.phone).toMatchObject({ e164: "+919876543210", findable: false });
    await call(db, true, "DELETE", "/phone");
    expect((await call(db, true, "GET", "/phone")).data.phone).toBeNull();
  });

  it("rejects bad numbers and codes, waits between sends, and gives up after five wrong codes", async () => {
    const { db, sqlite } = d1();
    const wa = fakeEvolution();
    expect((await call(db, true, "POST", "/phone/start", { phone: "12345" })).status).toBe(422);
    expect((await call(db, true, "POST", "/phone/verify", { code: "123456" })).status).toBe(410);
    await call(db, true, "POST", "/phone/start", { phone: "+44 7700 900123" });
    expect(wa.sent[0]!.number).toBe("447700900123");
    expect((await call(db, true, "POST", "/phone/start", { phone: "+44 7700 900123" })).status).toBe(429);
    const right = wa.code();
    const bad = right === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await call(db, true, "POST", "/phone/verify", { code: bad })).status).toBe(422);
    expect((await call(db, true, "POST", "/phone/verify", { code: right })).status).toBe(410);
    age(sqlite, ME, 31);
    expect((await call(db, true, "POST", "/phone/start", { phone: "+44 7700 900123" })).status).toBe(201);
  });

  it("limits codes per hour, and reports a number without WhatsApp", async () => {
    const { db, sqlite } = d1();
    fakeEvolution();
    for (let i = 0; i < 5; i++) {
      expect((await call(db, true, "POST", "/phone/start", { phone: "9876543210" })).status).toBe(201);
      age(sqlite, ME, 31);
    }
    const limited = await call(db, true, "POST", "/phone/start", { phone: "9876543210" });
    expect(limited.status).toBe(429);
    fakeEvolution(400);
    const r = await call(db, true, "POST", "/phone/start", { phone: "9123456780" }, BOB);
    expect(r.status).toBe(502);
    expect(r.error?.code).toBe("whatsapp_send_failed");
    expect(sqlite.prepare(`SELECT COUNT(*) AS n FROM split_phone_codes WHERE user_id = ?`).get(BOB)).toEqual({ n: 0 });
  });

  it("moves a number to whoever verifies it last", async () => {
    const { db, sqlite } = d1();
    const wa = fakeEvolution();
    await call(db, true, "POST", "/phone/start", { phone: "9876543210" });
    await call(db, true, "POST", "/phone/verify", { code: wa.code() });
    await call(db, true, "POST", "/phone/start", { phone: "9876543210" }, BOB);
    await call(db, true, "POST", "/phone/verify", { code: wa.code() }, BOB);
    expect(sqlite.prepare(`SELECT user_id FROM split_phone_numbers`).all()).toEqual([{ user_id: BOB }]);
  });
});

describe("SplitEco: contact matching (MB-12)", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  const hash = async (e164: string) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(e164))).toString("hex");

  async function verify(db: D1Database, user: string, phone: string) {
    const wa = fakeEvolution();
    await call(db, true, "POST", "/phone/start", { phone }, user);
    await call(db, true, "POST", "/phone/verify", { code: wa.code() }, user);
  }

  it("finds contacts by hashed number, only when they let friends find them, never yourself", async () => {
    const { db } = d1();
    await verify(db, BOB, "9876543210");
    await verify(db, "usr_carol", "9123456780");
    await verify(db, ME, "9000000001");
    await call(db, true, "PATCH", "/phone", { findable: false }, "usr_carol");

    const hashes = [await hash("+919876543210"), await hash("+919123456780"), await hash("+919000000001"), await hash("+919999999999"), "not-a-hash"];
    const r = await call(db, true, "POST", "/contacts/match", { hashes });
    expect(r.status).toBe(200);
    expect(r.data.matches).toHaveLength(1);
    expect(r.data.matches[0]).toMatchObject({ hash: hashes[0], userId: BOB });
    expect(typeof r.data.matches[0].avatarColor).toBe("string");
    expect(JSON.stringify(r.data)).not.toContain("9876543210");
  });

  it("refuses an oversized or missing list", async () => {
    const { db } = d1();
    expect((await call(db, true, "POST", "/contacts/match", {})).status).toBe(422);
    expect((await call(db, true, "POST", "/contacts/match", { hashes: Array(3001).fill("a".repeat(64)) })).status).toBe(422);
    expect((await call(db, true, "POST", "/contacts/match", { hashes: [] })).data).toEqual({ matches: [] });
  });

  it("matches across more hashes than one query can bind", async () => {
    const { db } = d1();
    await verify(db, BOB, "9876543210");
    const many = await Promise.all(Array.from({ length: 250 }, (_, i) => hash(`+9190000${String(i).padStart(5, "0")}`)));
    many.push(await hash("+919876543210"));
    expect((await call(db, true, "POST", "/contacts/match", { hashes: many })).data.matches.map((m: { userId: string }) => m.userId)).toEqual([BOB]);
  });
});

describe("SplitEco: phone numbers by Firebase SMS (MB-14)", () => {
  const realFetch = globalThis.fetch;
  const PROJECT = "spliteco-test";
  const FB = { FIREBASE_PROJECT_ID: PROJECT, FIREBASE_WEB_API_KEY: "AIza-test", FIREBASE_WEB_APP_ID: "1:2:web:3" };
  let keys: CryptoKeyPair;
  let other: CryptoKeyPair;
  let keyFetches = 0;

  const b64u = (b: Uint8Array | string) =>
    Buffer.from(typeof b === "string" ? new TextEncoder().encode(b) : b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

  async function token(claims: Record<string, unknown> = {}, opts: { kid?: string; sign?: CryptoKey; alg?: string } = {}) {
    const t = Math.floor(Date.now() / 1000);
    const header = b64u(JSON.stringify({ alg: opts.alg ?? "RS256", kid: opts.kid ?? "k1", typ: "JWT" }));
    const payload = b64u(
      JSON.stringify({
        iss: `https://securetoken.google.com/${PROJECT}`,
        aud: PROJECT,
        sub: "fb-user-1",
        iat: t - 5,
        exp: t + 3600,
        auth_time: t - 5,
        phone_number: "+919876543210",
        firebase: { sign_in_provider: "phone" },
        ...claims,
      }),
    );
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", opts.sign ?? keys.privateKey, new TextEncoder().encode(`${header}.${payload}`));
    return `${header}.${payload}.${b64u(new Uint8Array(sig))}`;
  }

  beforeAll(async () => {
    const alg = { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" };
    keys = (await crypto.subtle.generateKey(alg, true, ["sign", "verify"])) as CryptoKeyPair;
    other = (await crypto.subtle.generateKey(alg, true, ["sign", "verify"])) as CryptoKeyPair;
  });
  beforeEach(async () => {
    resetFirebaseKeyCache();
    keyFetches = 0;
    const jwk = { ...(await crypto.subtle.exportKey("jwk", keys.publicKey)), kid: "k1" };
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      if (!String(input).includes("securetoken@system.gserviceaccount.com")) throw new Error(`unexpected fetch ${String(input)}`);
      keyFetches++;
      return Response.json({ keys: [jwk] }, { headers: { "cache-control": "public, max-age=3600" } });
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("prefers SMS when Firebase is configured, and falls back to WhatsApp when it isn't or is switched off", async () => {
    const { db } = d1();
    const both = await call(db, true, "GET", "/phone", undefined, ME, FB);
    expect(both.data).toMatchObject({
      available: true,
      methods: ["sms", "whatsapp"],
      firebase: { projectId: PROJECT, apiKey: "AIza-test", authDomain: `${PROJECT}.firebaseapp.com`, appId: "1:2:web:3" },
    });
    expect((await call(db, false, "GET", "/phone", undefined, ME, FB)).data.methods).toEqual(["sms"]);
    expect((await call(db, true, "GET", "/phone", undefined, ME, { ...FB, FIREBASE_SMS: "off" })).data).toMatchObject({ methods: ["whatsapp"], firebase: null });
    // The project id can come from the FCM service account; the web key is still needed.
    const fromFcm = { FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: "from-fcm" }), FIREBASE_WEB_API_KEY: "AIza-test" };
    expect((await call(db, false, "GET", "/phone", undefined, ME, fromFcm)).data.firebase.projectId).toBe("from-fcm");
    expect((await call(db, true, "GET", "/phone", undefined, ME, { FIREBASE_PROJECT_ID: PROJECT })).data.methods).toEqual(["whatsapp"]);
    const off = await call(db, true, "POST", "/phone/verify-sms", { idToken: await token() });
    expect(off.status).toBe(503);
    expect(off.error?.code).toBe("sms_unavailable");
  });

  it("takes the number a valid Firebase phone sign-in proves", async () => {
    const { db, sqlite } = d1();
    const r = await call(db, false, "POST", "/phone/verify-sms", { idToken: await token() }, ME, FB);
    expect(r.status).toBe(200);
    expect(r.data.phone).toMatchObject({ e164: "+919876543210", findable: true });
    expect(sqlite.prepare(`SELECT user_id, e164 FROM split_phone_numbers`).all()).toEqual([{ user_id: ME, e164: "+919876543210" }]);
    // Bob proves the same number later: it moves to him. Keys are cached.
    await call(db, false, "POST", "/phone/verify-sms", { idToken: await token({ sub: "fb-user-2" }) }, BOB, FB);
    expect(sqlite.prepare(`SELECT user_id FROM split_phone_numbers`).all()).toEqual([{ user_id: BOB }]);
    expect(keyFetches).toBe(1);
  });

  it("rejects tokens that are forged, for another project, stale, or not a phone sign-in", async () => {
    const { db, sqlite } = d1();
    const t = Math.floor(Date.now() / 1000);
    const bad = [
      await token({}, { sign: other.privateKey }),
      await token({ aud: "someone-else" }),
      await token({ iss: "https://securetoken.google.com/someone-else" }),
      await token({ exp: t - 600 }),
      await token({ auth_time: t - 3600 }),
      await token({ firebase: { sign_in_provider: "google.com" } }),
      await token({ phone_number: undefined }),
      await token({}, { kid: "unknown" }),
      await token({}, { alg: "HS256" }),
      "not.a.token",
    ];
    for (const idToken of bad) {
      const r = await call(db, false, "POST", "/phone/verify-sms", { idToken }, ME, FB);
      expect([r.status, r.error?.code]).toEqual([401, "sms_token_invalid"]);
    }
    expect((await call(db, false, "POST", "/phone/verify-sms", {}, ME, FB)).status).toBe(422);
    expect(sqlite.prepare(`SELECT COUNT(*) AS n FROM split_phone_numbers`).get()).toEqual({ n: 0 });
  });
});
