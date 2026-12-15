/**
 * SplitEco Web Push: subscriptions, the VAPID-signed, aes128gcm-encrypted
 * send when a notification is made, and cleanup of dead endpoints.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { webcrypto } from "node:crypto";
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
    "310_opensplit_push",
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
const subtle = webcrypto.subtle as any; // eslint-disable-line @typescript-eslint/no-explicit-any

function b64u(b: ArrayBuffer | Uint8Array): string {
  return Buffer.from(b instanceof Uint8Array ? b : new Uint8Array(b)).toString("base64url");
}

async function vapidSecret(): Promise<string> {
  const kp = (await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"])) as CryptoKeyPair;
  const jwk = await subtle.exportKey("jwk", kp.privateKey);
  return JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d });
}

/** A browser's side: its ECDH key pair and auth secret, and RFC 8291 decryption. */
async function browser() {
  const kp = (await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const pub = new Uint8Array(await subtle.exportKey("raw", kp.publicKey));
  const auth = webcrypto.getRandomValues(new Uint8Array(16));
  const hk = async (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) =>
    new Uint8Array(await subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));
  const te = new TextEncoder();
  return {
    keys: { p256dh: b64u(pub), auth: b64u(auth) },
    async decrypt(body: Uint8Array): Promise<string> {
      const salt = body.slice(0, 16);
      const idlen = body[20]!;
      const asPub = body.slice(21, 21 + idlen);
      const cipher = body.slice(21 + idlen);
      const asKey = await subtle.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
      const shared = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: asKey }, kp.privateKey, 256));
      const ikm = await hk(auth, shared, new Uint8Array([...te.encode("WebPush: info\0"), ...pub, ...asPub]), 32);
      const cek = await hk(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
      const nonce = await hk(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
      const plain = new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: nonce }, await subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), cipher));
      expect(plain[plain.length - 1]).toBe(2);
      return new TextDecoder().decode(plain.slice(0, -1));
    },
  };
}

async function call(db: D1Database, secret: string | undefined, method: string, path: string, body?: unknown, as = ME) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${orgPublicId(ORG)}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": `${as.slice(4)}@example.com` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    {
      PLATFORM_DB: db,
      ...(secret ? { VAPID_PRIVATE_KEY: secret } : {}),
      MEMBERSHIP_WORKER: { fetch: async () => Response.json({ data: { memberships: [{ orgId: ORG, role: "owner" }] } }) },
    } as never,
    "req_test",
    { subjectId: as, subjectType: "user" },
  );
  const json = (await res.json()) as { data?: any; error?: { code: string } }; // eslint-disable-line @typescript-eslint/no-explicit-any
  return { status: res.status, data: json.data, error: json.error };
}

describe("SplitEco: Web Push", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("has no key until VAPID_PRIVATE_KEY is set, then hands out the public key", async () => {
    const { db } = d1();
    expect((await call(db, undefined, "GET", "/push/key")).data.publicKey).toBeNull();
    const secret = await vapidSecret();
    const key = (await call(db, secret, "GET", "/push/key")).data.publicKey as string;
    expect(Buffer.from(key, "base64url")).toHaveLength(65);
  });

  it("pushes an encrypted, VAPID-signed notification to the other member's device, and drops dead endpoints", async () => {
    const { db, sqlite } = d1();
    const secret = await vapidSecret();
    const bob = await browser();
    const sent: Array<{ url: string; headers: Headers; body: Uint8Array }> = [];
    let status = 201;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ url: String(input), headers: new Headers(init?.headers), body: new Uint8Array(init!.body as ArrayBuffer) });
      return new Response(null, { status });
    }) as typeof fetch;

    const g = (await call(db, secret, "POST", "/groups", { name: "Flat" })).data.group;
    sqlite.prepare(`INSERT INTO split_group_members (id, org_id, group_id, user_id, display_name, email, avatar_color, role, joined_at) VALUES ('gmb_b', ?, ?, ?, 'Bob', 'bob@example.com', '#000', 'member', '2026-01-01')`).run(ORG, g.id, BOB);
    expect((await call(db, secret, "POST", "/push/subscriptions", { endpoint: "https://push.example.com/send/abc123", keys: bob.keys }, BOB)).status).toBe(201);

    await call(db, secret, "POST", "/expenses", {
      groupId: g.id, description: "Rent", amountCents: 10000, currency: "INR", splitMethod: "equal",
      paidByUserId: ME, participants: [{ userId: ME }, { userId: BOB }],
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe("https://push.example.com/send/abc123");
    expect(sent[0]!.headers.get("content-encoding")).toBe("aes128gcm");
    expect(sent[0]!.headers.get("authorization")).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/);
    const payload = JSON.parse(await bob.decrypt(sent[0]!.body));
    expect(payload.title).toContain("Rent");
    expect(payload.body).toContain("You owe");
    expect(payload.url).toMatch(new RegExp(`^/orgs\\?group=${g.id}&expense=exp_`));

    status = 410;
    await call(db, secret, "POST", "/push/test", undefined, BOB);
    expect(sqlite.prepare(`SELECT COUNT(*) AS n FROM split_push_subscriptions`).get()).toEqual({ n: 0 });
  });

  it("validates subscriptions and only removes your own", async () => {
    const { db, sqlite } = d1();
    expect((await call(db, undefined, "POST", "/push/subscriptions", { endpoint: "nope" })).status).toBe(422);
    await call(db, undefined, "POST", "/push/subscriptions", { endpoint: "https://push.example.com/x/1", keys: { p256dh: "a", auth: "b" } }, BOB);
    await call(db, undefined, "DELETE", "/push/subscriptions", { endpoint: "https://push.example.com/x/1" }, ME);
    expect(sqlite.prepare(`SELECT COUNT(*) AS n FROM split_push_subscriptions`).get()).toEqual({ n: 1 });
    await call(db, undefined, "DELETE", "/push/subscriptions", { endpoint: "https://push.example.com/x/1" }, BOB);
    expect(sqlite.prepare(`SELECT COUNT(*) AS n FROM split_push_subscriptions`).get()).toEqual({ n: 0 });
  });
});
