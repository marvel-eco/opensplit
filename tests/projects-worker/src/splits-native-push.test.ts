/**
 * SplitEco phone-app push (epic mobile-apps, MB-5): FCM registration tokens,
 * the FCM HTTP v1 send when a notification is made, and cleanup of tokens FCM
 * reports as unregistered.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { webcrypto } from "node:crypto";
import { handleSplitsRoute } from "../../../apps/projects-worker/src/splits/router.js";
import { orgPublicId } from "../../../apps/projects-worker/src/ids.js";
import { resetFcmToken } from "../../../apps/projects-worker/src/splits/fcm.js";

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
const TOKEN_A = "fcm-token-aaaaaaaaaaaaaaaaaaaaaaaaaaaa:APA91b";
const TOKEN_B = "fcm-token-bbbbbbbbbbbbbbbbbbbbbbbbbbbb:APA91b";
const subtle = webcrypto.subtle as any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function serviceAccount(): Promise<{ secret: string; publicKey: CryptoKey }> {
  const kp = (await subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const pkcs8 = Buffer.from(await subtle.exportKey("pkcs8", kp.privateKey)).toString("base64");
  const pem = `-----BEGIN PRIVATE KEY-----\n${pkcs8.match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----\n`;
  return {
    secret: JSON.stringify({ type: "service_account", project_id: "spliteco-test", client_email: "push@spliteco-test.iam.gserviceaccount.com", private_key: pem }),
    publicKey: kp.publicKey,
  };
}

async function call(db: D1Database, fcm: string | undefined, method: string, path: string, body?: unknown, as = ME) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${orgPublicId(ORG)}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": `${as.slice(4)}@example.com` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    {
      PLATFORM_DB: db,
      ...(fcm ? { FCM_SERVICE_ACCOUNT: fcm } : {}),
      MEMBERSHIP_WORKER: { fetch: async () => Response.json({ data: { memberships: [{ orgId: ORG, role: "owner" }] } }) },
    } as never,
    "req_test",
    { subjectId: as, subjectType: "user" },
  );
  const json = (await res.json()) as { data?: any; error?: { code: string } }; // eslint-disable-line @typescript-eslint/no-explicit-any
  return { status: res.status, data: json.data, error: json.error };
}

const count = (sqlite: SqliteDb) => sqlite.prepare(`SELECT COUNT(*) AS n FROM split_native_push_tokens`).get();

describe("SplitEco: phone-app push through FCM (MB-5)", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    resetFcmToken();
  });

  it("registers a token per phone, moves it to whoever signed in last, and only removes your own", async () => {
    const { db, sqlite } = d1();
    expect((await call(db, undefined, "POST", "/push/native", { token: "short", platform: "android" })).status).toBe(422);
    expect((await call(db, undefined, "POST", "/push/native", { token: TOKEN_A, platform: "web" })).status).toBe(422);
    const saved = await call(db, undefined, "POST", "/push/native", { token: TOKEN_A, platform: "android" });
    expect(saved.status).toBe(201);
    expect(saved.data).toEqual({ registered: true, push: false });
    await call(db, undefined, "POST", "/push/native", { token: TOKEN_A, platform: "android" }, BOB);
    expect(sqlite.prepare(`SELECT user_id FROM split_native_push_tokens`).all()).toEqual([{ user_id: BOB }]);
    await call(db, undefined, "DELETE", "/push/native", { token: TOKEN_A }, ME);
    expect(count(sqlite)).toEqual({ n: 1 });
    await call(db, undefined, "DELETE", "/push/native", { token: TOKEN_A }, BOB);
    expect(count(sqlite)).toEqual({ n: 0 });
  });

  it("sends an expense notification to the other member's phones through FCM, signed by the service account", async () => {
    const { db, sqlite } = d1();
    const { secret, publicKey } = await serviceAccount();
    const calls: Array<{ url: string; headers: Headers; body: string }> = [];
    let sendStatus = 200;
    let sendBody: unknown = { name: "projects/spliteco-test/messages/1" };
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, headers: new Headers(init?.headers), body: String(init?.body ?? "") });
      if (url === "https://oauth2.googleapis.com/token") return Response.json({ access_token: "ya29.test", expires_in: 3600 });
      return Response.json(sendBody, { status: sendStatus });
    }) as typeof fetch;

    const g = (await call(db, secret, "POST", "/groups", { name: "Flat" })).data.group;
    sqlite.prepare(`INSERT INTO split_group_members (id, org_id, group_id, user_id, display_name, email, avatar_color, role, joined_at) VALUES ('gmb_b', ?, ?, ?, 'Bob', 'bob@example.com', '#000', 'member', '2026-01-01')`).run(ORG, g.id, BOB);
    expect((await call(db, secret, "POST", "/push/native", { token: TOKEN_A, platform: "android" }, BOB)).data.push).toBe(true);
    await call(db, secret, "POST", "/push/native", { token: TOKEN_B, platform: "ios" }, BOB);
    await call(db, secret, "POST", "/push/native", { token: "fcm-token-mine-cccccccccccccccccccc", platform: "ios" }, ME);

    const exp = (await call(db, secret, "POST", "/expenses", {
      groupId: g.id, description: "Rent", amountCents: 10000, currency: "INR", splitMethod: "equal",
      paidByUserId: ME, participants: [{ userId: ME }, { userId: BOB }],
    })).data;
    const expenseId = (exp.expense ?? exp).id as string;

    // One token exchange, signed with the service account's key.
    const auth = calls.filter((c) => c.url === "https://oauth2.googleapis.com/token");
    expect(auth).toHaveLength(1);
    const assertion = new URLSearchParams(auth[0]!.body).get("assertion")!;
    const [h, c, s] = assertion.split(".");
    expect(JSON.parse(Buffer.from(c!, "base64url").toString())).toMatchObject({
      iss: "push@spliteco-test.iam.gserviceaccount.com",
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
    });
    expect(await subtle.verify("RSASSA-PKCS1-v1_5", publicKey, Buffer.from(s!, "base64url"), Buffer.from(`${h}.${c}`))).toBe(true);

    // Bob's two phones, not mine.
    const sends = calls.filter((x) => x.url.startsWith("https://fcm.googleapis.com/"));
    expect(sends.map((x) => x.url)).toEqual([
      "https://fcm.googleapis.com/v1/projects/spliteco-test/messages:send",
      "https://fcm.googleapis.com/v1/projects/spliteco-test/messages:send",
    ]);
    expect(sends[0]!.headers.get("authorization")).toBe("Bearer ya29.test");
    const messages = sends.map((x) => JSON.parse(x.body).message);
    expect(messages.map((m) => m.token).sort()).toEqual([TOKEN_A, TOKEN_B].sort());
    expect(messages[0].notification.title).toContain("Rent");
    expect(messages[0].notification.body).toContain("You owe");
    expect(messages[0].data.url).toBe(`/orgs?group=${g.id}&expense=${expenseId}`);

    // FCM says a token is gone: it is deleted; other failures keep it.
    sendStatus = 404;
    sendBody = { error: { code: 404, status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } };
    await call(db, secret, "POST", "/expenses", {
      groupId: g.id, description: "Wifi", amountCents: 2000, currency: "INR", splitMethod: "equal",
      paidByUserId: ME, participants: [{ userId: ME }, { userId: BOB }],
    });
    expect(sqlite.prepare(`SELECT user_id FROM split_native_push_tokens`).all()).toEqual([{ user_id: ME }]);
    expect(calls.filter((x) => x.url === "https://oauth2.googleapis.com/token")).toHaveLength(1); // cached
  });

  it("sends nothing without FCM_SERVICE_ACCOUNT, and keeps tokens through other FCM errors", async () => {
    const { db, sqlite } = d1();
    const urls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      urls.push(String(input));
      if (String(input).includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
      return Response.json({ error: { status: "UNAVAILABLE" } }, { status: 503 });
    }) as typeof fetch;
    const g = (await call(db, undefined, "POST", "/groups", { name: "Flat" })).data.group;
    sqlite.prepare(`INSERT INTO split_group_members (id, org_id, group_id, user_id, display_name, email, avatar_color, role, joined_at) VALUES ('gmb_b', ?, ?, ?, 'Bob', 'bob@example.com', '#000', 'member', '2026-01-01')`).run(ORG, g.id, BOB);
    await call(db, undefined, "POST", "/push/native", { token: TOKEN_A, platform: "android" }, BOB);
    const expense = { groupId: g.id, description: "Rent", amountCents: 10000, currency: "INR", splitMethod: "equal", paidByUserId: ME, participants: [{ userId: ME }, { userId: BOB }] };
    await call(db, undefined, "POST", "/expenses", expense);
    expect(urls).toEqual([]);
    const { secret } = await serviceAccount();
    await call(db, secret, "POST", "/expenses", expense);
    expect(urls.filter((u) => u.includes("fcm.googleapis.com"))).toHaveLength(1);
    expect(count(sqlite)).toEqual({ n: 1 });
  });
});
