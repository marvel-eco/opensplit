/**
 * Insights totals on the server (CH-6): `GET /splits/insights` and the
 * expense list's drill-down filters, against in-memory SQLite with the real
 * migrations. The web app's `lib/insights.ts` is the reference: the same
 * expenses go through both and every figure must match.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SplitExpense, SplitExpenseCategory, SplitInsights, SplitInsightsBasis, SplitInsightsRange } from "@saas/contracts/splits";
import { handleSplitsRoute } from "../../../apps/projects-worker/src/splits/router.js";
import { orgPublicId } from "../../../apps/projects-worker/src/ids.js";
import {
  isPersonalExpense,
  shareCurrencies,
  shareRows,
  topTitles,
  ymd,
} from "../../../apps/web-console-next/src/lib/insights.js";
import { phoneFigures } from "../../../apps/web-console-next/src/lib/insights-source.js";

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

/** Just enough of D1 for the splits router; `sqlite` is the database underneath, `calls` counts round trips. */
function d1(): { db: D1Database; sqlite: SqliteDb; calls: { n: number } } {
  const sqlite = new DatabaseSync(":memory:");
  for (const m of readdirSync(migrations).filter((n) => n.includes("_opensplit_")).sort()) {
    sqlite.exec(readFileSync(join(migrations, m, "up.sql"), "utf8"));
  }
  const calls = { n: 0 };
  const stmt = (sql: string, args: unknown[] = []) => {
    const params = args.map((a) => (a === undefined ? null : a));
    const all = () => ({ results: sqlite.prepare(sql).all(...params) as Row[] });
    return {
      bind: (...next: unknown[]) => stmt(sql, next),
      runAll: all,
      all: async () => (calls.n++, all()),
      first: async () => (calls.n++, (sqlite.prepare(sql).get(...params) as Row | undefined) ?? null),
      run: async () => {
        calls.n++;
        const info = sqlite.prepare(sql).run(...params) as { changes?: number | bigint };
        return { success: true, meta: { changes: Number(info.changes ?? 0) } };
      },
    };
  };
  const db = {
    prepare: (sql: string) => stmt(sql),
    // Like D1: one round trip, each statement's rows in order.
    batch: async (list: Array<{ runAll: () => unknown }>) => (calls.n++, list.map((s) => s.runAll())),
  } as unknown as D1Database;
  return { db, sqlite, calls };
}

const ORG_UUID = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const OTHER_ORG = "11111111-2222-4333-8444-555555555555";
const ORG = orgPublicId(ORG_UUID);
const ME = "usr_me";
const FRIEND = "usr_friend";
const PERSONAL = "grp_personal_usr_me";
const HOME_GROUP = "grp_home";
/** A group in someone else's org that ME joined. */
const SHARED_GROUP = "grp_shared";
/** A group in someone else's org that ME is not in. */
const STRANGERS = "grp_strangers";

function env(db: D1Database) {
  return {
    PLATFORM_DB: db,
    ADMIN_EMAILS: "admin@example.com",
    MEMBERSHIP_WORKER: {
      fetch: async () => Response.json({ data: { memberships: [{ orgId: ORG_UUID, role: "owner" }] } }),
    },
  } as never;
}

async function get(db: D1Database, path: string, as = ME) {
  const res = await handleSplitsRoute(
    new Request(`https://api.test/v1/organizations/${ORG}/splits${path}`, { headers: { "x-actor-email": "me@example.com" } }),
    env(db),
    "req_test",
    { subjectId: as, subjectType: "user" },
  );
  const json = (await res.json()) as { data?: Record<string, unknown>; error?: { code: string; details?: { fields?: Record<string, string[]> } } };
  return { status: res.status, data: json.data as any, error: json.error }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

// ── Seed data ──────────────────────────────────────────────────────────────

interface Seed {
  id: string;
  orgId: string;
  groupId: string | null;
  description: string;
  category: SplitExpenseCategory;
  currency: string;
  amountCents: number;
  expenseDate: string;
  createdAt: string;
  deletedAt: string | null;
  shares: Array<{ userId: string; owedCents: number }>;
}

function addGroups(sqlite: SqliteDb) {
  const group = sqlite.prepare(`INSERT INTO split_groups (id, org_id, name, invite_code, created_by) VALUES (?, ?, ?, ?, ?)`);
  const member = sqlite.prepare(`INSERT INTO split_group_members (id, org_id, group_id, user_id, display_name) VALUES (?, ?, ?, ?, ?)`);
  group.run(PERSONAL, ORG_UUID, "Personal", "CODE-P", ME);
  group.run(HOME_GROUP, ORG_UUID, "Home", "CODE-H", ME);
  group.run(SHARED_GROUP, OTHER_ORG, "Trip", "CODE-S", FRIEND);
  group.run(STRANGERS, OTHER_ORG, "Strangers", "CODE-X", FRIEND);
  member.run("m1", ORG_UUID, PERSONAL, ME, "Me");
  member.run("m2", ORG_UUID, HOME_GROUP, ME, "Me");
  member.run("m3", ORG_UUID, HOME_GROUP, FRIEND, "Friend");
  member.run("m4", OTHER_ORG, SHARED_GROUP, ME, "Me");
  member.run("m5", OTHER_ORG, SHARED_GROUP, FRIEND, "Friend");
  member.run("m6", OTHER_ORG, STRANGERS, FRIEND, "Friend");
}

function addExpenses(sqlite: SqliteDb, seeds: readonly Seed[]) {
  const expense = sqlite.prepare(
    `INSERT INTO split_expenses (id, org_id, group_id, description, category, currency, amount_cents, split_method,
       paid_by_user_id, expense_date, created_by, deleted_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'exact', ?, ?, ?, ?, ?, ?)`,
  );
  const share = sqlite.prepare(`INSERT INTO split_expense_shares (id, org_id, expense_id, user_id, owed_cents) VALUES (?, ?, ?, ?, ?)`);
  for (const s of seeds) {
    expense.run(s.id, s.orgId, s.groupId, s.description, s.category, s.currency, s.amountCents, FRIEND, s.expenseDate, FRIEND, s.deletedAt, s.createdAt, s.createdAt);
    s.shares.forEach((sh, i) => share.run(`${s.id}-s${i}`, s.orgId, s.id, sh.userId, sh.owedCents));
  }
}

/** The expense as the API would return it, for lib/insights.ts. */
function asExpense(s: Seed): SplitExpense {
  return {
    id: s.id,
    orgId: s.orgId,
    groupId: s.groupId,
    description: s.description,
    category: s.category,
    currency: s.currency,
    amountCents: s.amountCents,
    expenseDate: s.expenseDate,
    createdAt: s.createdAt,
    deletedAt: s.deletedAt,
    shares: s.shares.map((sh) => ({ ...sh, shareInput: null })),
    payers: [],
  } as unknown as SplitExpense;
}

/** Whether the expense list would show this to ME: their own org, a group they joined elsewhere, or no group with them in it. */
const visible = (s: Seed) => s.orgId === ORG_UUID || s.groupId === SHARED_GROUP || (s.groupId === null && s.shares.some((sh) => sh.userId === ME));

const CATS: SplitExpenseCategory[] = ["food", "transport", "lodging", "utilities", "entertainment", "groceries", "general"];
const TITLES = ["Dinner", "dinner ", "  DINNER", "Café  Noir", "café noir", "CAFÉ NOIR", "Rent", "Uber", "uber", "Groceries", "", "   ", "Ünïcode  Ærø", "ünïcode ærø", "Movie night", "movie\tnight", "Chai"];

/** A repeatable stream of numbers in [0, 1). */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY_MS = 86_400_000;
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * `n` expenses on days from January 2025 to April 2027, of every kind the
 * rules tell apart: with and without a share, Personal, deleted, in a shared
 * group, out of sight, added on the day or later, at every hour.
 */
function makeSeeds(n: number): Seed[] {
  const rnd = random(42);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]!;
  const first = Date.UTC(2025, 0, 1);
  const span = Math.round((Date.UTC(2027, 3, 30) - first) / DAY_MS);
  const seeds: Seed[] = [];
  for (let i = 0; i < n; i++) {
    // More of them in the months the tests stand in, so every range has plenty.
    const dayMs = rnd() < 0.5 ? first + Math.floor(rnd() * span) * DAY_MS : Date.UTC(2026, 9, 1) + Math.floor(rnd() * 200) * DAY_MS;
    const day = utcDay(dayMs);
    // Added that day at some hour (the edges of the day too), or days later. No two at the same instant.
    const sameDay = rnd() < 0.7;
    const hour = pick([0, 0, 1, 5, 9, 12, 13, 17, 18, 19, 20, 22, 23, 23]);
    const createdMs = (sameDay ? dayMs : dayMs + (1 + Math.floor(rnd() * 9)) * DAY_MS) + hour * 3_600_000 + Math.floor(rnd() * 59) * 60_000 + i;
    const mine = Math.round(rnd() * 90_000) + 1;
    const kind = rnd();
    const where: Pick<Seed, "orgId" | "groupId" | "shares"> =
      kind < 0.36
        ? { orgId: ORG_UUID, groupId: HOME_GROUP, shares: [{ userId: ME, owedCents: mine }, { userId: FRIEND, owedCents: 700 }] }
        : kind < 0.46
          ? { orgId: ORG_UUID, groupId: PERSONAL, shares: [{ userId: ME, owedCents: mine }] }
          : kind < 0.54 // no group, only you: Personal too
            ? { orgId: ORG_UUID, groupId: null, shares: [{ userId: ME, owedCents: mine }] }
            : kind < 0.62 // no group, with a friend
              ? { orgId: ORG_UUID, groupId: null, shares: [{ userId: ME, owedCents: mine }, { userId: FRIEND, owedCents: 0 }] }
              : kind < 0.7 // you are on it but owe nothing
                ? { orgId: ORG_UUID, groupId: HOME_GROUP, shares: [{ userId: ME, owedCents: 0 }, { userId: FRIEND, owedCents: mine }] }
                : kind < 0.76 // someone else's entirely
                  ? { orgId: ORG_UUID, groupId: HOME_GROUP, shares: [{ userId: FRIEND, owedCents: mine }] }
                  : kind < 0.9
                    ? { orgId: OTHER_ORG, groupId: SHARED_GROUP, shares: [{ userId: ME, owedCents: mine }, { userId: FRIEND, owedCents: 300 }] }
                    : kind < 0.95 // another org's group you are not in, even with your name on it
                      ? { orgId: OTHER_ORG, groupId: STRANGERS, shares: [{ userId: ME, owedCents: mine }, { userId: FRIEND, owedCents: 300 }] }
                      : kind < 0.98 // a friend's, with no group: you see it when you are in it (UG-2)
                        ? { orgId: OTHER_ORG, groupId: null, shares: [{ userId: ME, owedCents: mine }, { userId: FRIEND, owedCents: 300 }] }
                        : { orgId: OTHER_ORG, groupId: null, shares: [{ userId: FRIEND, owedCents: mine }] };
    seeds.push({
      id: `exp_${String(i).padStart(4, "0")}`,
      ...where,
      description: pick(TITLES),
      category: pick(CATS),
      currency: rnd() < 0.75 ? "INR" : "USD",
      amountCents: where.shares.reduce((a, s) => a + s.owedCents, 0) || 1,
      // The date is stored as a day, or as a day with a time.
      expenseDate: rnd() < 0.5 ? day : `${day}T00:00:00.000Z`,
      createdAt: new Date(createdMs).toISOString(),
      deletedAt: rnd() < 0.06 ? "2027-01-01T00:00:00.000Z" : null,
    });
  }
  return seeds;
}

// ── The reference: lib/insights.ts on the same expenses ────────────────────

const isPersonal = (e: SplitExpense) => isPersonalExpense(e, ME, PERSONAL);

interface Filters {
  groupId?: string;
  category?: SplitExpenseCategory;
  basis?: SplitInsightsBasis;
}

/** What the page works out on the phone, in the shape the route answers with. */
function onPhone(expenses: SplitExpense[], range: SplitInsightsRange, currency: string, personal: boolean, now: Date, filters: Filters = {}) {
  const fig = phoneFigures(expenses, ME, { range, currency, personal, ...filters }, isPersonal, now, { personalGroupId: PERSONAL });
  return {
    today: ymd(now),
    window: fig.window,
    currencies: shareCurrencies(expenses, ME, filters.basis),
    hasPersonal: expenses.some((e) => !e.deletedAt && isPersonal(e)),
    allCount: fig.allCount,
    totalCents: fig.total,
    count: fig.count,
    firstDay: fig.firstDay,
    categories: fig.cats,
    days: [...fig.byDay.entries()].map(([day, t]) => ({ day, ...t })).sort((a, b) => a.day.localeCompare(b.day)),
    titles: fig.tops,
    previous: fig.previous ? { start: fig.previous.start, end: fig.previous.end, totalCents: fig.previous.total } : null,
    rows: fig.rows,
  };
}

const ECHOED = new Set(["range", "currency", "tz", "personal", "groupId", "category", "basis"]);
/** The route's figures, without the question it echoes. */
const fromServer = (i: SplitInsights) => Object.fromEntries(Object.entries(i).filter(([k]) => !ECHOED.has(k)));

const RANGES: SplitInsightsRange[] = ["1M", "3M", "6M", "1Y", "All"];
/** Zones with no daylight saving, so one offset holds all year: the route takes minutes, not a zone name. */
const ZONES: Array<[string, number]> = [
  ["UTC", 0],
  ["Asia/Kolkata", 330],
  ["America/Bogota", -300],
  ["Pacific/Kiritimati", 840],
  ["Pacific/Pago_Pago", -660],
];
const NOWS = [
  "2026-12-23T10:00:00.000Z", // mid-month
  "2026-12-02T12:00:00.000Z", // day 2: no pace yet
  "2027-01-01T20:30:00.000Z", // New Year: the day, month and year differ by zone
  "2027-03-31T08:00:00.000Z", // a 31st: month arithmetic
  "2026-03-01T03:00:00.000Z", // after a short February
];

const realNow = Date.now;
// Jest hands tests a copy of process.env; the time zone follows the real one.
const realEnv = (process as unknown as { getBuiltinModule(id: string): { env: Record<string, string | undefined> } }).getBuiltinModule("node:process").env;
const realTz = realEnv.TZ;
/** Stand at `iso` in `zone`: the worker reads the clock, lib/insights.ts reads local time. */
function standAt(iso: string, zone: string): Date {
  realEnv.TZ = zone;
  const ms = Date.parse(iso);
  Date.now = () => ms;
  return new Date(ms);
}
afterEach(() => {
  Date.now = realNow;
  if (realTz === undefined) delete realEnv.TZ;
  else realEnv.TZ = realTz;
});

const insightsPath = (range: string, currency: string, tz: number, personal: boolean, f: Filters = {}) =>
  `/insights?range=${range}&currency=${currency}&tz=${tz}&personal=${personal ? 1 : 0}` +
  `${f.groupId ? `&group=${f.groupId}` : ""}${f.category ? `&category=${f.category}` : ""}${f.basis ? `&basis=${f.basis}` : ""}`;

describe("GET /splits/insights: the same numbers as lib/insights.ts", () => {
  const seeds = makeSeeds(900);
  const expenses = seeds.filter(visible).map(asExpense);
  const { db, sqlite, calls } = d1();
  addGroups(sqlite);
  addExpenses(sqlite, seeds);

  it("has more shares than the 250 the page used to load", () => {
    expect(shareRows(expenses, ME, "INR").length).toBeGreaterThan(250);
  });

  for (const [zone, tz] of ZONES) {
    it(`matches every figure, for every range, currency and Personal setting, in ${zone}`, async () => {
      let compared = 0;
      for (const iso of NOWS) {
        for (const range of RANGES) {
          for (const currency of ["INR", "USD"]) {
            for (const personal of [true, false]) {
              const now = standAt(iso, zone);
              expect(now.getTimezoneOffset() + tz).toBe(0);
              const { rows, ...want } = onPhone(expenses, range, currency, personal, now);
              const res = await get(db, insightsPath(range, currency, tz, personal));
              expect(res.status).toBe(200);
              const got = res.data.insights as SplitInsights;
              expect({ at: iso, range, currency, personal, ...fromServer(got) }).toEqual({ at: iso, range, currency, personal, ...want });
              expect(got).toMatchObject({ range, currency, tz, personal });
              if (rows.length > 0) compared++;
            }
          }
        }
      }
      // Not a comparison of empty with empty.
      expect(compared).toBeGreaterThan(90);
    });
  }

  it("matches with every group, category and basis filter", async () => {
    let compared = 0;
    let previous = 0;
    for (const [iso, zone, tz] of [[NOWS[0]!, "Asia/Kolkata", 330], [NOWS[3]!, "America/Bogota", -300]] as const) {
      const now = standAt(iso, zone);
      for (const range of ["1M", "3M", "All"] as const) {
        for (const groupId of [undefined, HOME_GROUP, SHARED_GROUP, PERSONAL]) {
          for (const category of [undefined, "food", "general"] as const) {
            for (const basis of ["share", "total"] as const) {
              for (const personal of [true, false]) {
                const f: Filters = { ...(groupId ? { groupId } : {}), ...(category ? { category } : {}), basis };
                const { rows, ...want } = onPhone(expenses, range, "INR", personal, now, f);
                const got = (await get(db, insightsPath(range, "INR", tz, personal, f))).data.insights as SplitInsights;
                expect({ range, personal, ...f, ...fromServer(got) }).toEqual({ range, personal, ...f, ...want });
                expect(got).toMatchObject({ groupId: groupId ?? null, category: category ?? null, basis });
                if (rows.length > 0) compared++;
                if (want.previous?.totalCents) previous++;
              }
            }
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(200);
    expect(previous).toBeGreaterThan(100);
  });

  // IV-1: a third person, on some expenses because they owe and on others because they paid.
  const THIRD = "usr_third";
  const thirdOwes = new Set(seeds.filter((s, i) => i % 5 === 0 && s.shares.length === 2).map((s) => s.id));
  const thirdPaid = new Set(seeds.filter((s, i) => i % 7 === 0 && s.shares.length === 2).map((s) => s.id));
  const addThird = () => {
    for (const id of thirdOwes) sqlite.prepare(`INSERT OR IGNORE INTO split_expense_shares (id, org_id, expense_id, user_id, owed_cents) VALUES (?, ?, ?, ?, ?)`).run(`${id}-t`, ORG_UUID, id, THIRD, 50);
    for (const id of thirdPaid) sqlite.prepare(`INSERT OR IGNORE INTO split_expense_payers (id, org_id, expense_id, user_id, paid_cents) VALUES (?, ?, ?, ?, ?)`).run(`${id}-p`, ORG_UUID, id, THIRD, 50);
    // On it, but owing and paying nothing: not in it.
    for (const s of seeds.filter((x, i) => i % 11 === 0 && !thirdOwes.has(x.id))) sqlite.prepare(`INSERT OR IGNORE INTO split_expense_shares (id, org_id, expense_id, user_id, owed_cents) VALUES (?, ?, ?, ?, 0)`).run(`${s.id}-t`, ORG_UUID, s.id, THIRD);
  };
  const clean = () => {
    sqlite.exec(`DELETE FROM split_expense_shares WHERE user_id = '${THIRD}'`);
    sqlite.exec(`DELETE FROM split_expense_payers WHERE user_id = '${THIRD}'`);
  };
  const inIt = (id: string): string[] => {
    const s = seeds.find((x) => x.id === id)!;
    return [...s.shares.filter((sh) => sh.owedCents > 0 && sh.userId !== ME).map((sh) => sh.userId), ...(thirdOwes.has(id) || thirdPaid.has(id) ? [THIRD] : [])];
  };

  it("adds up by group and by person, and narrows to one person (IV-1)", async () => {
    addThird();
    try {
      const now = standAt(NOWS[0]!, "Asia/Kolkata");
      const tally = <K,>(rows: Array<{ keys: K[]; cents: number }>) => {
        const m = new Map<K, { cents: number; count: number }>();
        for (const r of rows) for (const k of r.keys) m.set(k, { cents: (m.get(k)?.cents ?? 0) + r.cents, count: (m.get(k)?.count ?? 0) + 1 });
        return new Map([...m].sort((a, b) => b[1].cents - a[1].cents));
      };
      let both = 0;
      for (const range of ["1M", "6M", "All"] as const) {
        for (const basis of ["share", "total"] as const) {
          for (const personal of [true, false]) {
            for (const groupId of [undefined, HOME_GROUP, PERSONAL]) {
              for (const category of [undefined, "food"] as const) {
                for (const person of [undefined, FRIEND, THIRD]) {
                  const rows = (f: Filters) => onPhone(expenses, range, "INR", personal, now, { basis, ...(category ? { category } : {}), ...f }).rows;
                  const withPerson = <T extends { expense: SplitExpense }>(l: T[]) => (person ? l.filter((r) => inIt(r.expense.id).includes(person)) : l);
                  const path = `${insightsPath(range, "INR", 330, personal, { basis, ...(groupId ? { groupId } : {}), ...(category ? { category } : {}) })}&totals=groups,people${person ? `&person=${person}` : ""}`;
                  const got = (await get(db, path)).data.insights as SplitInsights;
                  const shown = withPerson(rows(groupId ? { groupId } : {}));
                  expect([got.count, got.totalCents, got.personId ?? null]).toEqual([shown.length, shown.reduce((a, r) => a + r.cents, 0), person ?? null]);
                  // Not narrowed by its own filter.
                  const groups = tally(withPerson(rows({})).map((r) => ({ keys: [isPersonal(r.expense) ? PERSONAL : r.expense.groupId], cents: r.cents })));
                  expect(new Map(got.groups!.map(({ groupId: g, ...t }) => [g, t]))).toEqual(groups);
                  expect(got.groups!.map((g) => g.cents)).toEqual([...groups.values()].map((g) => g.cents));
                  const people = tally(rows(groupId ? { groupId } : {}).map((r) => ({ keys: inIt(r.expense.id), cents: r.cents })));
                  expect(new Map(got.people!.map(({ userId, ...t }) => [userId, t]))).toEqual(people);
                  expect(got.people!.map((p) => p.cents)).toEqual([...people.values()].map((p) => p.cents));
                  if (people.size === 2 && groups.size > 2) both++;
                  // The list behind it is the same expenses.
                  if (range === "All" && person && basis === "share") {
                    const list = (await get(db, `/expenses?limit=250&mine=1&currency=INR&person=${person}${personal ? "" : "&personal=0"}${groupId ? `&group=${groupId}` : ""}${category ? `&category=${category}` : ""}`)).data.expenses as SplitExpense[];
                    expect(new Set(list.map((e) => e.id))).toEqual(new Set(list.length === 250 ? list.map((e) => e.id) : shown.map((r) => r.expense.id)));
                    expect(list.every((e) => inIt(e.id).includes(person))).toBe(true);
                  }
                }
              }
            }
          }
        }
      }
      expect(both).toBeGreaterThan(10);
    } finally {
      clean();
    }
  });

  it("says nothing of groups, people or a person unless asked", async () => {
    standAt(NOWS[0]!, "UTC");
    const got = (await get(db, insightsPath("All", "INR", 0, true))).data.insights as SplitInsights;
    expect(Object.keys(got).filter((k) => ["groups", "people", "personId"].includes(k))).toEqual([]);
    const bad = await get(db, `${insightsPath("All", "INR", 0, true)}&totals=groups,cats&person=`);
    expect([bad.status, Object.keys(bad.error!.details!.fields!)]).toEqual([400, ["person", "totals"]]);
  });

  it("shows nothing of a group you cannot see", async () => {
    standAt(NOWS[0]!, "UTC");
    for (const basis of ["share", "total"] as const) {
      const got = (await get(db, insightsPath("All", "INR", 0, true, { groupId: STRANGERS, basis }))).data.insights as SplitInsights;
      expect(got).toMatchObject({ totalCents: 0, count: 0, categories: [], days: [], titles: [], previous: null });
      const list = await get(db, `/expenses?currency=INR&group=${STRANGERS}${basis === "share" ? "&mine=1" : ""}`);
      expect(list.data.expenses).toEqual([]);
    }
  });

  it("covers each rule with real data", () => {
    const now = standAt(NOWS[0]!, "Asia/Kolkata");
    const all = onPhone(expenses, "All", "INR", true, now);
    const without = onPhone(expenses, "All", "INR", false, now);
    expect(all.hasPersonal).toBe(true);
    expect(without.totalCents).toBeLessThan(all.totalCents);
    expect(all.categories).toHaveLength(7);
    expect(all.currencies).toEqual(["INR", "USD"]);
    // Titles that differ only by case or spacing are one row.
    expect(new Set(all.titles.map((t) => t.title.toLowerCase())).size).toBe(all.titles.length);
    expect(all.titles.some((t) => t.count > 3)).toBe(true);
    expect(onPhone(expenses, "6M", "INR", true, now).previous!.totalCents).toBeGreaterThan(0);
    expect(seeds.some((s) => s.deletedAt && visible(s) && s.shares.some((sh) => sh.userId === ME && sh.owedCents > 0))).toBe(true);
  });

  it("takes two round trips to the database", async () => {
    standAt(NOWS[0]!, "UTC");
    await get(db, insightsPath("All", "INR", 0, true)); // warm the org-access cache
    const before = calls.n;
    await get(db, insightsPath("All", "INR", 0, true));
    expect(calls.n - before).toBe(2);
  });

  it("reads expenses through the existing indexes, never a full scan", async () => {
    const plans: string[] = [];
    const explaining = {
      prepare: (sql: string) => {
        const bound = (args: unknown[]): Record<string, unknown> => ({
          bind: (...next: unknown[]) => bound(next),
          all: async () => db.prepare(sql).bind(...args).all(),
          runAll: () => {
            if (sql.includes("split_expenses")) {
              plans.push((sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args) as Array<{ detail: string }>).map((r) => r.detail).join("\n"));
            }
            return { results: sqlite.prepare(sql).all(...args) as Row[] };
          },
        });
        return bound([]);
      },
      batch: async (list: Array<{ runAll: () => unknown }>) => list.map((s) => s.runAll()),
    } as unknown as D1Database;
    standAt(NOWS[0]!, "UTC");
    expect((await get(explaining, insightsPath("6M", "INR", 0, false))).status).toBe(200);
    // First, whether the caller is in a split without a group elsewhere (UG-2): found by person.
    expect(plans).toHaveLength(7);
    const probe = plans.shift()!;
    expect(probe).toMatch(/idx_split_expense_shares_user/);
    expect(probe).not.toMatch(/SCAN (e|split_\w+)\b/);
    for (const plan of plans) {
      // No walk over a whole table: each read of expenses starts from an org, each read of shares from an expense.
      expect(plan).not.toMatch(/SCAN (e|s|o)\b/);
      expect(plan).toMatch(/SEARCH e USING INDEX idx_split_expenses_\w+ \(org_id=\?/);
    }
    // The statements over a range read only its days: the caller's org, then each shared group.
    for (const plan of plans.slice(3, 5)) {
      expect(plan).toMatch(/SEARCH e USING INDEX idx_split_expenses_org_date \(org_id=\? AND expense_date>\? AND expense_date<\?\)/);
      expect(plan).toMatch(/SEARCH e USING INDEX idx_split_expenses_group \(org_id=\? AND group_id=\? AND expense_date>\? AND expense_date<\?\)/);
    }
    // The one for the time before it reads nothing newer.
    expect(plans[5]).toMatch(/SEARCH e USING INDEX idx_split_expenses_org_date \(org_id=\? AND expense_date<\?\)/);
    // Every statement that needs your share finds it by the share index.
    expect(plans.filter((p) => /SEARCH s USING INDEX idx_split_expense_shares_expense/.test(p))).toHaveLength(5);
    // By group and by person (IV-1), and narrowed to one: the same days, then each expense's own people.
    plans.length = 0;
    expect((await get(explaining, `${insightsPath("6M", "INR", 0, false)}&totals=groups,people&person=${FRIEND}`)).status).toBe(200);
    expect(plans).toHaveLength(9);
    for (const plan of plans.slice(7)) {
      expect(plan).not.toMatch(/SCAN (e|s|o)\b/);
      expect(plan).toMatch(/SEARCH e USING INDEX idx_split_expenses_org_date \(org_id=\? AND expense_date>\? AND expense_date<\?\)/);
    }
    expect(plans[8]).toMatch(/SEARCH o USING INDEX idx_split_expense_payers_expense/);
  });

  describe("the expense list's filters, for a drill-down", () => {
    const ids = (list: Array<{ id: string }>) => list.map((e) => e.id);

    it("lists a category's expenses, biggest share first, however old", async () => {
      const now = standAt(NOWS[0]!, "Asia/Kolkata");
      const { rows, window } = onPhone(expenses, "All", "INR", true, now);
      const want = rows.filter((r) => r.expense.category === "food").sort((a, b) => b.cents - a.cents);
      expect(want.length).toBeGreaterThan(20);
      expect(window.start).toBeNull();
      const res = await get(db, `/expenses?mine=1&currency=INR&category=food&sort=share&limit=250`);
      expect(res.status).toBe(200);
      expect(res.data.expenses.map((e: SplitExpense) => e.shares.find((s) => s.userId === ME)!.owedCents)).toEqual(want.map((r) => r.cents));
      expect(new Set(ids(res.data.expenses))).toEqual(new Set(want.map((r) => r.expense.id)));
      // Some of them are older than anything in the newest 250 the plain list returns.
      const newest = (await get(db, `/expenses?limit=250`)).data.expenses as SplitExpense[];
      expect(newest).toHaveLength(250);
      const oldestLoaded = newest[newest.length - 1]!.expenseDate.slice(0, 10);
      expect(res.data.expenses.some((e: SplitExpense) => e.expenseDate.slice(0, 10) < oldestLoaded)).toBe(true);
      // And each comes back whole, with everyone's shares.
      expect(res.data.expenses[0].shares.length).toBeGreaterThan(0);
    });

    it("lists one day, a range's window and no Personal", async () => {
      const now = standAt(NOWS[0]!, "Asia/Kolkata");
      const { rows, window } = onPhone(expenses, "6M", "INR", false, now);
      const inRange = await get(db, `/expenses?mine=1&currency=INR&personal=0&from=${window.start}&to=${window.end}&limit=250`);
      expect(new Set(ids(inRange.data.expenses))).toEqual(new Set(rows.map((r) => r.expense.id)));
      const day = rows[Math.floor(rows.length / 2)]!.day;
      const onDay = await get(db, `/expenses?mine=1&currency=INR&personal=0&from=${day}&to=${day}`);
      expect(new Set(ids(onDay.data.expenses))).toEqual(new Set(rows.filter((r) => r.day === day).map((r) => r.expense.id)));
      expect(onDay.data.expenses.length).toBeGreaterThan(0);
    });

    it("lists a title's expenses, ignoring case and spacing, newest first", async () => {
      const now = standAt(NOWS[0]!, "Asia/Kolkata");
      const { rows } = onPhone(expenses, "All", "INR", true, now);
      for (const [key, raw] of [["café noir", "  CAFÉ   noir "], ["ünïcode ærø", "ünïcode ærø"], ["", ""]] as const) {
        const want = topTitles(rows, 100).find((t) => (t.title === "Untitled" ? "" : t.title.toLowerCase()) === key)!;
        expect(want.rows.length).toBeGreaterThan(3);
        const res = await get(db, `/expenses?mine=1&currency=INR&limit=250&title=${encodeURIComponent(raw)}`);
        expect(ids(res.data.expenses)).toEqual(want.rows.map((r) => r.expense.id));
      }
      // The key the route hands out is the one the filter takes.
      const top = (await get(db, insightsPath("All", "INR", 330, true))).data.insights.titles[0];
      const res = await get(db, `/expenses?mine=1&currency=INR&limit=250&title=${encodeURIComponent(top.key)}`);
      expect(res.data.expenses).toHaveLength(top.count);
    });

    it("lists one group's bills, biggest first, for a column of total spend", async () => {
      const now = standAt(NOWS[0]!, "Asia/Kolkata");
      for (const groupId of [HOME_GROUP, SHARED_GROUP, PERSONAL]) {
        const { rows, window } = onPhone(expenses, "3M", "INR", true, now, { groupId, category: "food", basis: "total" });
        expect(rows.length).toBeGreaterThan(0);
        const res = await get(db, `/expenses?currency=INR&group=${groupId}&category=food&from=${window.start}&to=${window.end}&sort=amount&limit=250`);
        expect(new Set(ids(res.data.expenses))).toEqual(new Set(rows.map((r) => r.expense.id)));
        expect(res.data.expenses.map((e: SplitExpense) => e.amountCents)).toEqual(rows.map((r) => r.cents).sort((a, b) => b - a));
      }
    });

    it("without mine=1 keeps expenses you have no share in", async () => {
      const day = seeds.find((s) => visible(s) && !s.deletedAt && !s.shares.some((sh) => sh.userId === ME))!.expenseDate.slice(0, 10);
      const want = seeds.filter((s) => visible(s) && !s.deletedAt && s.expenseDate.slice(0, 10) === day).map((s) => s.id);
      const res = await get(db, `/expenses?from=${day}&to=${day}`);
      expect(new Set(ids(res.data.expenses))).toEqual(new Set(want));
    });

    it("rejects a filter it cannot read", async () => {
      const res = await get(db, `/expenses?from=yesterday&category=fun&currency=rupees`);
      expect(res.status).toBe(400);
      expect(Object.keys(res.error!.details!.fields!).sort()).toEqual(["category", "currency", "from"]);
    });
  });

  describe("what another person can see", () => {
    it("never counts or lists an expense outside your org and your groups", async () => {
      standAt(NOWS[0]!, "UTC");
      const hidden = seeds.filter((s) => !visible(s) && !s.deletedAt);
      // They carry ME's name and a share, so only the visibility rule keeps them out.
      expect(hidden.filter((s) => s.shares.some((sh) => sh.userId === ME && sh.owedCents > 0)).length).toBeGreaterThan(20);
      const listed = new Set<string>();
      for (const currency of ["INR", "USD"]) {
        for (const s of (await get(db, `/expenses?mine=1&currency=${currency}&limit=250&from=2026-06-01`)).data.expenses) listed.add(s.id);
        for (const s of (await get(db, `/expenses?currency=${currency}&limit=250&to=2025-12-31`)).data.expenses) listed.add(s.id);
      }
      expect(listed.size).toBeGreaterThan(100);
      for (const s of hidden) expect(listed.has(s.id)).toBe(false);
    });

    it("gives a friend their own share, and a stranger nothing", async () => {
      standAt(NOWS[0]!, "UTC");
      // The friend's home org here is ORG too (the test's membership stub), and they are in the shared groups.
      const friend = (await get(db, insightsPath("All", "INR", 0, true), FRIEND)).data.insights as SplitInsights;
      const friendShares = seeds
        .filter((s) => (s.orgId === ORG_UUID || s.groupId === SHARED_GROUP || s.groupId === STRANGERS || s.groupId === null) && !s.deletedAt && s.currency === "INR")
        .flatMap((s) => s.shares.filter((sh) => sh.userId === FRIEND && sh.owedCents > 0));
      expect(friend.totalCents).toBe(friendShares.reduce((a, s) => a + s.owedCents, 0));
      expect(friend.count).toBe(friendShares.length);

      const stranger = (await get(db, insightsPath("All", "INR", 0, true), "usr_stranger")).data.insights as SplitInsights;
      expect(stranger).toMatchObject({ totalCents: 0, count: 0, allCount: 0, currencies: [], categories: [], days: [], titles: [], firstDay: null, previous: null });
      expect((await get(db, `/expenses?mine=1&limit=250`, "usr_stranger")).data.expenses).toEqual([]);
    });
  });
});

describe("GET /splits/insights: time zones and bad input", () => {
  function one(over: Partial<Seed>): Seed {
    return {
      id: "exp_one",
      orgId: ORG_UUID,
      groupId: HOME_GROUP,
      description: "Late dinner",
      category: "food",
      currency: "INR",
      amountCents: 900,
      expenseDate: "2026-12-10",
      createdAt: "2026-12-10T20:00:00.000Z",
      deletedAt: null,
      shares: [{ userId: ME, owedCents: 400 }, { userId: FRIEND, owedCents: 500 }],
      ...over,
    };
  }

  it("takes today and the range from the caller's clock", async () => {
    const { db, sqlite } = d1();
    addGroups(sqlite);
    addExpenses(sqlite, [
      one({ id: "exp_dec", expenseDate: "2026-12-31", createdAt: "2026-12-31T09:00:00.000Z" }),
      one({ id: "exp_jan", expenseDate: "2027-01-01", createdAt: "2027-01-01T09:00:00.000Z" }),
    ]);
    // 20:30 UTC on New Year's Eve: still December in Bogotá, already January in India.
    standAt("2026-12-31T20:30:00.000Z", "UTC");
    const at = async (tz: number) => (await get(db, insightsPath("1M", "INR", tz, true))).data.insights as SplitInsights;
    const bogota = await at(-300);
    expect(bogota.today).toBe("2026-12-31");
    expect(bogota).toMatchObject({ totalCents: 400, count: 1, window: { start: "2026-12-02", end: "2026-12-31" } });
    const india = await at(330);
    expect(india.today).toBe("2027-01-01");
    expect(india).toMatchObject({ totalCents: 800, count: 2, window: { start: "2026-12-03", end: "2027-01-01" } });
  });

  it("leaves a deleted expense out of everything", async () => {
    const { db, sqlite } = d1();
    addGroups(sqlite);
    addExpenses(sqlite, [one({}), one({ id: "exp_gone", currency: "USD", deletedAt: "2026-12-11T00:00:00.000Z" })]);
    standAt("2026-12-23T10:00:00.000Z", "UTC");
    const inr = (await get(db, insightsPath("All", "INR", 0, true))).data.insights as SplitInsights;
    expect(inr.currencies).toEqual(["INR"]);
    const usd = (await get(db, insightsPath("All", "USD", 0, true))).data.insights as SplitInsights;
    expect(usd).toMatchObject({ totalCents: 0, count: 0, allCount: 0 });
  });

  it("rejects a range, currency, time zone or filter it cannot read", async () => {
    const { db } = d1();
    for (const [path, field] of [
      ["/insights?range=2Y&currency=INR&tz=0", "range"],
      ["/insights?currency=INR&tz=0", "range"],
      ["/insights?range=1M&tz=0", "currency"],
      ["/insights?range=1M&currency=INR&tz=900", "tz"],
      ["/insights?range=1M&currency=INR&tz=abc", "tz"],
      ["/insights?range=1M&currency=INR&tz=0&category=fun", "category"],
      ["/insights?range=1M&currency=INR&tz=0&basis=paid", "basis"],
      ["/insights?range=1M&currency=INR&tz=0&group=", "group"],
    ] as const) {
      const res = await get(db, path);
      expect(res.status).toBe(400);
      expect(res.error!.code).toBe("validation_failed");
      expect(Object.keys(res.error!.details!.fields!)).toEqual([field]);
    }
    const res = await handleSplitsRoute(
      new Request(`https://api.test/v1/organizations/${ORG}/splits/insights?range=1M&currency=INR&tz=0`, { method: "POST" }),
      env(db),
      "req_test",
      { subjectId: ME, subjectType: "user" },
    );
    expect(res.status).toBe(405);
  });
});
