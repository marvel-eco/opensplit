/**
 * Payment requests for people without an account (epic payment-requests, PQ-1).
 * Runs on in-memory SQLite with every real migration.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "../../../packages/db/src/manifest.js";
import { route } from "../../../apps/projects-worker/src/router.js";
import { notificationUrl } from "../../../apps/projects-worker/src/splits/notifications.js";
import { orgPublicId } from "../../../apps/projects-worker/src/ids.js";
import type { PublicSplitPaymentRequest, SplitPairSum, SplitPaymentRequest } from "../../../packages/contracts/src/splits.js";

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

type Row = Record<string, unknown>;
type Data = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const migrations = join(process.cwd(), "../../packages/db/src/migrations");
const schema = manifest.migrations.map((m) => readFileSync(join(migrations, m.path), "utf8"));

let sqlite: SqliteDb;
let db: D1Database;
let events: Array<{ to: string; type: string; id?: string | null }>;

beforeEach(() => {
  events = [];
  sqlite = new DatabaseSync(":memory:");
  for (const sql of schema) sqlite.exec(sql);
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
  db = {
    prepare: (sql: string) => stmt(sql),
    batch: async (list: Array<{ all: () => Promise<unknown> }>) => {
      const out: unknown[] = [];
      for (const s of list) out.push(await s.all());
      return out;
    },
  } as unknown as D1Database;
});

const id = (n: number) => `usr_${String(n).padStart(32, "0")}`;
const NILA = id(1);
const ASHA = id(2);
const DEV_JOINED = id(3);
const DEV = "frn_dev";
const BEN = "frn_ben";
const ORG: Record<string, string> = Object.fromEntries(
  [NILA, ASHA, DEV_JOINED].map((u, i) => [u, `${i + 1}0000000-0000-4000-8000-000000000000`]),
);
const GOA = "grp_goa";

function env(user: string | null) {
  return {
    PLATFORM_DB: db,
    MEMBERSHIP_WORKER: { fetch: async () => Response.json({ data: { memberships: [{ orgId: ORG[user ?? NILA], role: "owner" }] } }) },
    REALTIME_HUB: {
      idFromName: (n: string) => n,
      get: (to: string) => ({ publish: async (e: { type: string; id?: string | null }) => void events.push({ to, type: e.type, id: e.id ?? null }), closeAll: async () => undefined }),
    },
  } as never;
}

async function call(user: string, method: string, path: string, body?: unknown): Promise<{ status: number; data: Data; error?: { message: string } }> {
  const res = await route(
    new Request(`https://api.test/v1/organizations/${orgPublicId(ORG[user]!)}/splits${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor-email": "x@example.com", "x-actor-subject-id": user, "x-actor-subject-type": "user" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    env(user),
  );
  return { status: res.status, ...((await res.json()) as { data: Data }) };
}

/** The friend's side: no account and no session, only the code. */
async function link(code: string, step?: string, body?: unknown) {
  const res = await route(
    new Request(`https://api.test/v1/pay/${code}${step ? `/${step}` : ""}`, {
      method: step ? "POST" : "GET",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    env(null),
  );
  const json = (await res.json()) as { data: PublicSplitPaymentRequest; error?: { code: string } };
  return { status: res.status, headers: res.headers, data: json.data, error: json.error, text: JSON.stringify(json) };
}

/** Goa trip: Nila, Asha (an account), Dev and Ben (no account). */
function seed(simplify = 0) {
  const org = ORG[NILA]!;
  sqlite
    .prepare(`INSERT INTO split_groups (id, org_id, name, invite_code, created_by, simplify_debts, default_currency) VALUES (?, ?, 'Goa trip', 'goa', ?, ?, 'INR')`)
    .run(GOA, org, NILA, simplify);
  const m = sqlite.prepare(`INSERT INTO split_group_members (id, org_id, group_id, user_id, display_name) VALUES (?, ?, ?, ?, ?)`);
  m.run("m1", org, GOA, NILA, "Nila Menon");
  m.run("m2", org, GOA, ASHA, "Asha Rao");
  m.run("m3", org, GOA, DEV, "Dev");
  m.run("m4", org, GOA, BEN, "Ben");
}

const spend = (paidByUserId: string, amountCents: number, people: string[], over: Data = {}) =>
  call(NILA, "POST", "/expenses", {
    description: "Dinner",
    amountCents,
    currency: "INR",
    groupId: GOA,
    expenseDate: "2026-12-20",
    splitMethod: "equal",
    paidByUserId,
    participants: people.map((userId) => ({ userId })),
    ...over,
  });

const share = async (amountCents: number, personUserId = DEV, currency = "INR") =>
  (await call(NILA, "POST", "/payment-requests", { personUserId, currency, amountCents })).data.request as SplitPaymentRequest;
const sums = async (person = DEV) => (await call(NILA, "GET", `/payment-requests/sums?person=${person}`)).data.sums as SplitPairSum[];
const payments = () => sqlite.prepare(`SELECT * FROM split_settlements`).all() as Row[];
const inbox = async (user = NILA) => (await call(user, "GET", "/notifications")).data.notifications as Array<{ title: string; type: string }>;

describe("sharing a card", () => {
  it("says how the balance adds up, and the sum always does", async () => {
    seed();
    await spend(NILA, 100_000, [NILA, DEV]);
    await spend(DEV, 30_000, [NILA, DEV]);
    await spend(NILA, 60_000, [NILA, DEV, BEN], { groupId: null });
    await call(NILA, "POST", "/settlements", { fromUserId: DEV, toUserId: NILA, amountCents: 5_000, currency: "INR", groupId: GOA });
    const [s] = await sums();
    expect(s).toEqual({
      currency: "INR",
      balanceCents: 50_000,
      lentCents: 70_000,
      borrowedCents: 15_000,
      settledCents: 5_000,
      evenedCents: 0,
      expenseCount: 3,
      expenseTotalCents: 190_000,
      groups: ["Goa trip"],
      withoutGroup: true,
    });
  });

  it("is the balance Home shows, with a line for what was evened out through others", async () => {
    seed();
    // Ben owes Dev and Dev owes Nila, so in the fewest payments Ben pays Nila.
    await spend(NILA, 100_000, [NILA, DEV]);
    await spend(DEV, 40_000, [DEV, BEN]);
    const [s] = await sums();
    const home = (await call(NILA, "GET", "/balances")).data.friends.find((f: Data) => f.userId === DEV);
    expect(s!.balanceCents).toBe(home.netBalances[0].amountCents);
    expect(s!.balanceCents).toBe(30_000);
    expect(s!.lentCents - s!.borrowedCents - s!.settledCents + s!.evenedCents).toBe(s!.balanceCents);
    expect(s!.evenedCents).toBe(-20_000);
  });

  it("keeps the link when you share again, with the new amount", async () => {
    seed();
    await spend(NILA, 100_000, [NILA, DEV]);
    const first = await share(50_000);
    expect(first).toMatchObject({ kind: "ask", state: "sent", amountCents: 50_000 });
    expect(first.code).toMatch(/^[A-Za-z0-9]{24}$/);
    expect(first.id).not.toContain(first.code);
    const again = await share(20_000);
    expect(again).toMatchObject({ id: first.id, code: first.code, amountCents: 20_000 });
    expect((await call(NILA, "GET", "/payment-requests")).data.requests).toHaveLength(1);
    // Somebody else sees none of it.
    expect((await call(ASHA, "GET", "/payment-requests")).data.requests).toEqual([]);
    expect((await call(ASHA, "DELETE", `/payment-requests/${first.id}`)).status).toBe(404);
    expect((await call(ASHA, "POST", `/payment-requests/${first.id}/confirm`)).status).toBe(404);
  });

  it("refuses more than is owed, nothing owed, and someone with an account", async () => {
    seed();
    expect((await call(NILA, "POST", "/payment-requests", { personUserId: DEV, currency: "INR", amountCents: 100 })).status).toBe(409);
    await spend(NILA, 100_000, [NILA, DEV]);
    expect((await call(NILA, "POST", "/payment-requests", { personUserId: DEV, currency: "INR", amountCents: 50_001 })).status).toBe(422);
    expect((await call(NILA, "POST", "/payment-requests", { personUserId: ASHA, currency: "INR", amountCents: 100 })).status).toBe(422);
    expect((await call(NILA, "POST", "/payment-requests", { personUserId: DEV, currency: "INR", amountCents: 0 })).status).toBe(422);
  });
});

describe("the link", () => {
  it("shows only what is between the two", async () => {
    seed();
    await call(NILA, "PUT", `/payment-handles/${NILA}`, { upiId: "nila@okhdfcbank" });
    await spend(NILA, 120_000, [NILA, DEV, ASHA, BEN]);
    await spend(ASHA, 9_000, [NILA, ASHA, BEN], { description: "Cab to the airport" });
    await spend(DEV, 20_000, [NILA, DEV]);
    const r = await share((await sums())[0]!.balanceCents);
    const seen = await link(r.code);
    expect(seen.status).toBe(200);
    expect(seen.data).toMatchObject({ kind: "ask", state: "sent", toName: "Dev", upiId: "nila@okhdfcbank", changed: false });
    expect(seen.data.expenses.map((e) => [e.billCents, e.splitBetween, e.cents, e.groupName])).toEqual(
      expect.arrayContaining([
        [120_000, 4, 30_000, "Goa trip"],
        [20_000, 2, -10_000, "Goa trip"],
      ]),
    );
    expect(seen.data.expenses).toHaveLength(2);
    for (const hidden of ["Asha", "Ben", "Cab to the airport", ASHA, BEN, NILA, DEV, r.id]) expect(seen.text).not.toContain(hidden);
    expect(seen.headers.get("x-robots-tag")).toContain("noindex");
    expect(seen.headers.get("cache-control")).toBe("no-store");
  });

  it("isn't opened by reading it, only by the page saying so", async () => {
    seed();
    await spend(NILA, 100_000, [NILA, DEV]);
    const r = await share(50_000);
    await link(r.code);
    await link(r.code);
    const state = async () => ((await call(NILA, "GET", "/payment-requests")).data.requests as SplitPaymentRequest[])[0]!;
    expect(await state()).toMatchObject({ state: "sent", openedAt: null });
    await link(r.code, "opened");
    expect((await state()).state).toBe("opened");
    expect(events.filter((e) => e.type === "request.changed" && e.to === NILA)).toHaveLength(2); // shared, opened
    await link(r.code, "opened");
    expect(events.filter((e) => e.type === "request.changed")).toHaveLength(2);
    expect(await inbox()).toEqual([]);
  });

  it("stops when cancelled and after 60 days, and an unknown code finds nothing", async () => {
    seed();
    await spend(NILA, 100_000, [NILA, DEV]);
    const r = await share(50_000);
    expect((await link("a".repeat(24))).status).toBe(404);
    expect((await link("1' OR 1=1")).status).toBe(404);
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    sqlite.prepare(`UPDATE split_payment_requests SET shared_at = ?`).run(ago(59));
    expect((await link(r.code)).status).toBe(200);
    sqlite.prepare(`UPDATE split_payment_requests SET shared_at = ?`).run(ago(61));
    expect((await link(r.code)).status).toBe(410);
    expect((await link(r.code, "paid")).status).toBe(410);
    // Sharing again makes a new link; the old one stays dead.
    const next = await share(50_000);
    expect(next.code).not.toBe(r.code);
    expect((await link(r.code)).status).toBe(410);
    await call(NILA, "DELETE", `/payment-requests/${next.id}`);
    expect((await link(next.code)).status).toBe(410);
    expect((await link(next.code, "paid")).status).toBe(410);
  });

  it("shows today's amount when the balance has changed, and says so", async () => {
    seed();
    await spend(NILA, 100_000, [NILA, DEV]);
    const r = await share(50_000);
    await spend(NILA, 20_000, [NILA, DEV]);
    expect((await link(r.code)).data).toMatchObject({ amountCents: 60_000, askedCents: 50_000, changed: true });
    // A part stays that part, unless less than that is left.
    await share(30_000);
    expect((await link(r.code)).data).toMatchObject({ amountCents: 30_000, changed: false });
    await call(NILA, "POST", "/settlements", { fromUserId: DEV, toUserId: NILA, amountCents: 50_000, currency: "INR", groupId: GOA });
    expect((await link(r.code)).data).toMatchObject({ amountCents: 10_000, changed: true });
  });
});

describe("closing it", () => {
  it("clears only once the person who got the money confirms, and only once", async () => {
    seed();
    await spend(NILA, 100_000, [NILA, DEV]);
    const r = await share(50_000);
    expect((await call(NILA, "POST", `/payment-requests/${r.id}/confirm`)).status).toBe(409);

    expect((await link(r.code, "paid")).data).toMatchObject({ state: "said_paid", amountCents: 50_000 });
    await link(r.code, "paid", { amountCents: 1 }); // a second tap changes nothing
    expect(payments()).toEqual([]);
    expect((await sums())[0]!.balanceCents).toBe(50_000);
    expect((await inbox()).map((n) => n.title)).toEqual(["Dev says they've paid ₹500.00"]);
    // Sharing again would lose their answer.
    expect((await call(NILA, "POST", "/payment-requests", { personUserId: DEV, currency: "INR", amountCents: 100 })).status).toBe(409);

    // Two devices at the same moment.
    const both = await Promise.all([1, 2].map(() => call(NILA, "POST", `/payment-requests/${r.id}/confirm`)));
    expect(both.map((b) => b.status)).toEqual([200, 200]);
    expect(both.filter((b) => b.data.settlement)).toHaveLength(1);
    await call(NILA, "POST", `/payment-requests/${r.id}/confirm`);
    expect(payments()).toMatchObject([{ from_user_id: DEV, to_user_id: NILA, amount_cents: 50_000, group_id: GOA, payment_method: "upi", created_by: NILA }]);
    expect(await sums()).toEqual([]);
    expect((await call(NILA, "GET", "/payment-requests")).data.requests).toEqual([]);

    // The link now only says it's done, whatever is added later.
    await spend(NILA, 10_000, [NILA, DEV], { description: "Something new" });
    const after = await link(r.code);
    expect(after.data).toMatchObject({ state: "confirmed", amountCents: 50_000, sum: null, expenses: [], upiId: null });
    expect(after.text).not.toContain("Something new");
  });

  it("takes a part payment and leaves the rest owed", async () => {
    seed();
    await spend(NILA, 100_000, [NILA, DEV]);
    const r = await share(50_000);
    expect((await link(r.code, "paid", { amountCents: -5 })).status).toBe(422);
    expect((await link(r.code, "paid", { amountCents: 1.5 })).status).toBe(422);
    await link(r.code, "paid", { amountCents: 20_000 });
    expect((await call(NILA, "POST", `/payment-requests/${r.id}/confirm`)).data.settlement.amountCents).toBe(20_000);
    expect((await sums())[0]!.balanceCents).toBe(30_000);
  });

  it("goes back to unpaid when you say it hasn't come", async () => {
    seed();
    await spend(NILA, 100_000, [NILA, DEV]);
    const r = await share(50_000);
    await link(r.code, "paid");
    const no = await call(NILA, "POST", `/payment-requests/${r.id}/not-yet`);
    expect(no.data.request).toMatchObject({ state: "opened", saidCents: null });
    expect((await link(r.code)).data).toMatchObject({ state: "opened", notYet: true, amountCents: 50_000 });
    expect((await link(r.code, "paid")).data).toMatchObject({ state: "said_paid", notYet: false });
    expect(payments()).toEqual([]);
  });

  it("doesn't count the money twice when you had already used Settle up", async () => {
    seed();
    await spend(NILA, 100_000, [NILA, DEV]);
    const r = await share(50_000);
    await link(r.code, "paid");
    await call(NILA, "POST", "/settlements", { fromUserId: DEV, toUserId: NILA, amountCents: 50_000, currency: "INR", groupId: GOA });
    const done = await call(NILA, "POST", `/payment-requests/${r.id}/confirm`);
    expect(done.data).toMatchObject({ settlement: null, request: { state: "confirmed" } });
    expect(payments()).toHaveLength(1);
  });

  it("for money you sent, the friend confirms from the link", async () => {
    seed();
    await spend(DEV, 100_000, [NILA, DEV]);
    const r = await share(50_000);
    expect(r.kind).toBe("sent");
    expect((await link(r.code)).data).toMatchObject({ kind: "sent", amountCents: 50_000, upiId: null });
    expect((await link(r.code, "paid")).status).toBe(409);
    expect((await call(NILA, "POST", `/payment-requests/${r.id}/confirm`)).status).toBe(409);

    expect((await link(r.code, "not-received")).data).toMatchObject({ notYet: true });
    await link(r.code, "not-received");
    expect((await inbox()).map((n) => n.title)).toEqual(["Dev says ₹500.00 hasn't arrived yet"]);

    const both = await Promise.all([link(r.code, "received"), link(r.code, "received")]);
    expect(both.map((b) => b.data.state)).toEqual(["confirmed", "confirmed"]);
    expect(payments()).toMatchObject([{ from_user_id: NILA, to_user_id: DEV, amount_cents: 50_000, created_by: NILA }]);
    expect((await inbox()).map((n) => n.title).filter((t) => t === "Dev got your ₹500.00")).toHaveLength(1);
    expect(events).toContainEqual({ to: NILA, type: "payment.added", id: payments()[0]!.id as string });
  });

  it("opens the friend's page from the notification", () => {
    expect(notificationUrl({ type: "payment_recorded", actorUserId: DEV })).toBe("/orgs?friend=frn_dev");
    expect(notificationUrl({ type: "payment_recorded", actorUserId: DEV, settlementId: "stl_1" })).toBe("/orgs");
    expect(notificationUrl({ type: "payment_recorded", actorUserId: DEV, groupId: GOA })).toBe("/orgs?group=grp_goa");
  });
});

describe("joining and leaving", () => {
  it("moves a person's requests with them, and the link can't be used to join", async () => {
    seed();
    await spend(NILA, 100_000, [NILA, DEV]);
    const r = await share(50_000);
    expect((await call(DEV_JOINED, "POST", `/invites/${r.code}/join`, {})).status).toBe(404);

    const invite = await call(NILA, "POST", `/groups/${GOA}/members/${DEV}/invite`);
    const joined = await call(DEV_JOINED, "POST", `/invites/${invite.data.invite.code}/join`, {});
    expect(joined.status).toBeLessThan(300);
    expect(sqlite.prepare(`SELECT person_user_id FROM split_payment_requests`).all()).toEqual([{ person_user_id: DEV_JOINED }]);
    expect((await link(r.code)).data).toMatchObject({ state: "sent", amountCents: 50_000 });
    await link(r.code, "paid");
    await call(NILA, "POST", `/payment-requests/${r.id}/confirm`);
    expect(payments()).toMatchObject([{ from_user_id: DEV_JOINED, to_user_id: NILA }]);
    expect((await inbox(DEV_JOINED)).map((n) => n.type)).toContain("payment_recorded");
  });

  it("closes the links of a deleted account", async () => {
    seed();
    await spend(NILA, 100_000, [NILA, DEV]);
    const r = await share(50_000);
    await call(NILA, "POST", "/account/forget");
    expect((await link(r.code)).status).toBe(404);
  });
});
