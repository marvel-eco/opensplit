// The splits tools: which are listed for which scopes, what each asks
// api-edge (always with the delegated token), the draft → save rule, and the
// itemized and split math against the console's and projects-worker's own.

import { computeItemized as consoleItemized, type BillAdjustment, type BillItem } from "@console/lib/itemized";
import { computeExpenseSplit as serverSplit } from "@projects-worker/splits/math";
import { computeItemized } from "@mcp-worker/itemized";
import { computeExpenseSplit } from "@mcp-worker/split-math";
import { insightsOf } from "@mcp-worker/tools/read";
import type { SplitExpense, SplitParticipantInput } from "@saas/contracts/splits";
import { CONSOLE, DELEGATED, DELEGATION, USER, callTool, connect, dataOf, fail, listTools, ok, world, type World } from "./helpers.js";

const ORG = "org_personal1";
const GROUP = "grp_goa";
const ME = USER;
const ANU = "usr_anu";
const DEV = "usr_dev";
const S = `/v1/organizations/${ORG}/splits`;

const READ = ["list_organizations", "list_groups", "get_group", "list_friends", "get_balances", "search_expenses", "get_expense", "get_activity", "get_insights", "settle_up_link"];
const WRITE = ["draft_expense", "save_expense", "edit_expense", "delete_expense", "restore_expense", "add_comment"];

const member = (userId: string, displayName: string) => ({
  id: `mem_${userId}`,
  groupId: GROUP,
  userId,
  displayName,
  email: null,
  avatarColor: "#000",
  role: "member",
  joinedAt: "2026-01-01T00:00:00.000Z",
});

const group = {
  id: GROUP,
  orgId: ORG,
  name: "Goa Trip",
  type: "trip",
  icon: "",
  defaultCurrency: "INR",
  simplifyDebts: true,
  inviteCode: "x",
  createdBy: ME,
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  members: [member(ME, "Me Myself"), member(ANU, "Anu"), member(DEV, "Dev")],
};

function expense(over: Partial<SplitExpense> = {}): SplitExpense {
  return {
    id: "exp_1",
    orgId: ORG,
    groupId: GROUP,
    description: "Sunset cruise",
    category: "entertainment",
    currency: "INR",
    amountCents: 300000,
    splitMethod: "equal",
    paidByUserId: ANU,
    expenseDate: "2026-11-12",
    notes: null,
    receiptUrl: null,
    recurringRuleId: null,
    createdBy: ANU,
    deletedAt: null,
    createdAt: "2026-11-12T10:00:00.000Z",
    updatedAt: "2026-11-12T10:00:00.000Z",
    payers: [{ userId: ANU, paidCents: 300000 }],
    shares: [
      { userId: ANU, owedCents: 100000, shareInput: "1" },
      { userId: DEV, owedCents: 100000, shareInput: "1" },
      { userId: ME, owedCents: 100000, shareInput: "1" },
    ],
    ...over,
  };
}

/** A workspace with one group (Anu, Dev and the person) and one friend outside it (Rio). */
function splitsWorld(w: World, expenses: SplitExpense[] = [expense()]): void {
  w.edge.on("GET /v1/organizations", () => ok({ organizations: [{ id: ORG, name: "Personal", slug: "personal", createdAt: "2026-01-01T00:00:00.000Z" }] }));
  w.edge.on(`GET ${S}/balances`, () =>
    ok({
      actorUserId: ME,
      overallBalances: [{ currency: "INR", amountCents: -100000 }],
      youOwe: [{ currency: "INR", amountCents: 100000 }],
      youAreOwed: [],
      friends: [
        { userId: ANU, displayName: "Anu", email: null, avatarColor: "#000", netBalances: [{ currency: "INR", amountCents: -100000 }], sharedGroupIds: [GROUP] },
        { userId: "usr_rio", displayName: "Rio", email: null, avatarColor: "#000", netBalances: [], sharedGroupIds: [] },
      ],
      groups: [{ groupId: GROUP, name: "Goa Trip", type: "trip", icon: "", defaultCurrency: "INR", memberCount: 3, actorBalances: [{ currency: "INR", amountCents: -100000 }], totalSpent: [] }],
    }),
  );
  w.edge.on(`GET ${S}/groups`, () => ok({ groups: [group] }));
  w.edge.on(`GET ${S}/groups/${GROUP}`, () => ok({ group }));
  w.edge.on(`GET ${S}/groups/${GROUP}/balances`, () =>
    ok({
      groupId: GROUP,
      simplifyDebts: true,
      members: [
        { userId: ANU, displayName: "Anu", avatarColor: "#000", balances: [{ currency: "INR", amountCents: 200000 }] },
        { userId: ME, displayName: "Me", avatarColor: "#000", balances: [{ currency: "INR", amountCents: -100000 }] },
        { userId: DEV, displayName: "Dev", avatarColor: "#000", balances: [{ currency: "INR", amountCents: -100000 }] },
      ],
      transfers: [
        { fromUserId: ME, toUserId: ANU, currency: "INR", amountCents: 100000 },
        { fromUserId: DEV, toUserId: ANU, currency: "INR", amountCents: 100000 },
      ],
      totalSpent: [{ currency: "INR", amountCents: 300000 }],
    }),
  );
  w.edge.on(`GET ${S}/friends`, () => ok({ friends: [{ id: "frd_1", orgId: ORG, userId: "usr_rio", displayName: "Rio", email: null, avatarColor: "#000", createdAt: "x" }] }));
  w.edge.on(`GET ${S}/expenses`, () => ok({ expenses }));
  w.edge.on(`GET ${S}/expenses/exp_1`, () => ok({ expense: expenses[0] }));
  w.edge.on(`GET ${S}/expenses/exp_1/comments`, () => ok({ comments: [{ id: "cmt_1", expenseId: "exp_1", authorUserId: ANU, authorName: "Anu", body: "Worth it", createdAt: "x" }] }));
  w.edge.on(`GET ${S}/activity`, () =>
    ok({ items: [{ id: "a1", kind: "expense", groupId: GROUP, groupName: "Goa Trip", expenseId: "exp_1", title: "Sunset cruise", subtitle: "Anu paid", currency: "INR", amountCents: 300000, actorUserId: ANU, actorName: "Anu", createdAt: "x" }] }),
  );
  w.edge.on(`POST ${S}/expenses`, (req) => ok({ expense: expense({ id: "exp_new", ...(req.body as object) }) }, 201));
}

async function connected(scopes = ["splits.read", "splits.write"]): Promise<{ w: World; token: string }> {
  const w = world();
  splitsWorld(w);
  const { accessToken } = await connect(w, scopes);
  return { w, token: accessToken };
}

/** Every call a tool made to api-edge (the connect flow's own calls left out). */
function toolCalls(w: World) {
  return w.edge.calls.filter((c) => !c.path.startsWith("/v1/auth/"));
}

function writes(w: World) {
  return toolCalls(w).filter((c) => c.method !== "GET");
}

describe("tools listed by scope", () => {
  test("splits.read lists the reads only", async () => {
    const { w, token } = await connected(["splits.read"]);
    expect(await listTools(w, token)).toEqual(READ);
  });

  test("splits.read and splits.write list everything", async () => {
    const { w, token } = await connected();
    expect(await listTools(w, token)).toEqual([...READ, ...WRITE]);
  });

  test("splits.write alone lists the writes only", async () => {
    const { w, token } = await connected(["splits.write"]);
    expect(await listTools(w, token)).toEqual(WRITE);
  });

  test("a tool outside the grant's scopes can't be called", async () => {
    const { w, token } = await connected(["splits.read"]);
    const r = await callTool(w, token, "draft_expense", { orgId: ORG, description: "x", amountCents: 100 });
    expect(r.isError).toBe(true);
    expect(writes(w)).toHaveLength(0);
  });

  test("every write tool's description says to show the draft or confirm first", async () => {
    const { w, token } = await connected();
    const res = await (await import("./helpers.js")).rpc(w, token, "tools/list");
    const tools = ((await res.json()) as { result: { tools: Array<{ name: string; description: string }> } }).result.tools;
    const desc = Object.fromEntries(tools.map((t) => [t.name, t.description]));
    expect(desc.draft_expense).toMatch(/Show the draft to the person and call save_expense only after they confirm/);
    expect(desc.edit_expense).toMatch(/Show the draft to the person and call save_expense only after they confirm/);
    expect(desc.save_expense).toMatch(/only after the person has seen that draft and said yes/);
  });
});

describe("splits.read", () => {
  test("every call goes to api-edge with the delegated token", async () => {
    const { w, token } = await connected();
    for (const [name, args] of [
      ["list_organizations", {}],
      ["list_groups", { orgId: ORG }],
      ["get_group", { orgId: ORG, groupId: GROUP }],
      ["list_friends", { orgId: ORG }],
      ["get_balances", { orgId: ORG }],
      ["search_expenses", { orgId: ORG }],
      ["get_expense", { orgId: ORG, expenseId: "exp_1" }],
      ["get_activity", { orgId: ORG }],
      ["get_insights", { orgId: ORG }],
    ] as const) {
      const r = await callTool(w, token, name, args);
      expect([name, r.isError ?? false]).toEqual([name, false]);
    }
    const calls = toolCalls(w);
    expect(calls.length).toBeGreaterThan(9);
    for (const c of calls) expect(c.headers.get("authorization")).toBe(`Bearer ${DELEGATED}`);
    expect(writes(w)).toHaveLength(0);
  });

  test("list_organizations gives the ids the other tools need", async () => {
    const { w, token } = await connected();
    const r = await callTool(w, token, "list_organizations");
    expect(dataOf(r)).toEqual({ organizations: [{ id: ORG, name: "Personal", slug: "personal" }] });
  });

  test("get_group answers members with ids, balances and the settle-up plan", async () => {
    const { w, token } = await connected();
    const d = dataOf<{ members: Array<{ id: string; name: string; balance: string }>; settleUp: unknown[] }>(
      await callTool(w, token, "get_group", { orgId: ORG, groupId: GROUP }),
    );
    expect(d.members).toEqual([
      { id: ME, name: "You", role: "member", balance: "owes ₹1,000.00" },
      { id: ANU, name: "Anu", role: "member", balance: "gets back ₹2,000.00" },
      { id: DEV, name: "Dev", role: "member", balance: "owes ₹1,000.00" },
    ]);
    expect(d.settleUp).toEqual([
      { from: "You", to: "Anu", amount: "₹1,000.00" },
      { from: "Dev", to: "Anu", amount: "₹1,000.00" },
    ]);
  });

  test("search_expenses filters by group, words and dates", async () => {
    const w = world();
    splitsWorld(w, [
      expense({ id: "e1", description: "Cab to airport", expenseDate: "2026-11-20" }),
      expense({ id: "e2", description: "Dinner", notes: "cab tip included", expenseDate: "2026-11-02" }),
      expense({ id: "e3", description: "Cab home", expenseDate: "2026-10-01" }),
    ]);
    const { accessToken } = await connect(w, ["splits.read"]);
    const r = await callTool(w, accessToken, "search_expenses", { orgId: ORG, groupId: GROUP, text: "cab", from: "2026-11-01", to: "2026-11-30" });
    expect(dataOf<{ expenses: Array<{ id: string }> }>(r).expenses.map((e) => e.id)).toEqual(["e1", "e2"]);
    const call = w.edge.last(`${S}/expenses`);
    expect(call.search.get("groupId")).toBe(GROUP);
    expect(call.search.get("limit")).toBe("250");
  });

  test("get_expense includes its comments", async () => {
    const { w, token } = await connected();
    const d = dataOf<{ comments: Array<{ body: string }>; shares: unknown[] }>(await callTool(w, token, "get_expense", { orgId: ORG, expenseId: "exp_1" }));
    expect(d.comments.map((c) => c.body)).toEqual(["Worth it"]);
    expect(d.shares).toHaveLength(3);
  });

  test("get_insights: the person's share this month against last, and the top categories", () => {
    const list = [
      expense({ expenseDate: "2026-11-03", category: "food", shares: [{ userId: ME, owedCents: 5000, shareInput: null }] }),
      expense({ expenseDate: "2026-11-10", category: "transport", shares: [{ userId: ME, owedCents: 2000, shareInput: null }] }),
      expense({ expenseDate: "2026-11-11", category: "food", shares: [{ userId: ME, owedCents: 1000, shareInput: null }] }),
      expense({ expenseDate: "2026-10-28", category: "food", shares: [{ userId: ME, owedCents: 4000, shareInput: null }] }),
      expense({ expenseDate: "2026-11-12", category: "food", shares: [{ userId: ANU, owedCents: 9999, shareInput: null }] }),
    ];
    const i = insightsOf(list, ME, "2026-11");
    expect(i).toMatchObject({ currency: "INR", thisMonth: 8000, lastMonth: 4000, count: 3 });
    expect(i.top).toEqual([
      ["food", 6000],
      ["transport", 2000],
    ]);
    expect(insightsOf(list, ME, "2026-01")).toMatchObject({ thisMonth: 0, lastMonth: 0, lastMonthLabel: "2025-12" });
  });

  test("settle_up_link is a link into the app and records nothing", async () => {
    const { w, token } = await connected();
    const r = await callTool(w, token, "settle_up_link", { orgId: ORG, groupId: GROUP, friendId: ANU });
    const d = dataOf<{ url: string; recordsPayment: boolean }>(r);
    expect(d.recordsPayment).toBe(false);
    expect(d.url).toBe(`${CONSOLE}/orgs/personal/splits?group=${GROUP}&friend=${ANU}&settle=1`);
    expect(toolCalls(w).every((c) => c.method === "GET" && c.path === "/v1/organizations")).toBe(true);
  });

  test("a scope refusal reads in plain words", async () => {
    const { w, token } = await connected();
    w.edge.on(`GET ${S}/activity`, () => fail(403, "forbidden", { reason: "scope" }));
    const r = await callTool(w, token, "get_activity", { orgId: ORG });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toMatch(/OpenSplit didn't allow this/);
  });
});

describe("splits.write: drafts the person confirms", () => {
  test("draft_expense saves nothing and answers the exact split; save_expense saves it once", async () => {
    const { w, token } = await connected();
    const r = await callTool(w, token, "draft_expense", { orgId: ORG, groupId: GROUP, description: "Fuel", amountCents: 100000, paidBy: ANU });
    expect(r.isError).toBeFalsy();
    expect(r.content[0]!.text).toMatch(/^DRAFT — nothing is saved yet/);
    expect(writes(w)).toHaveLength(0);
    const d = dataOf<{ token: string; shares: Array<{ id: string; share: string }>; addsUpTo: string }>(r);
    expect(d.token).toMatch(/^drf_[0-9a-f]{32}$/);
    // 1000.00 over three: the cent goes by userId order, as projects-worker does.
    expect(d.shares).toEqual([
      { name: "You", id: ME, share: "₹333.34" },
      { name: "Anu", id: ANU, share: "₹333.33" },
      { name: "Dev", id: DEV, share: "₹333.33" },
    ]);
    expect(d.addsUpTo).toBe("₹1,000.00");
    expect(w.kv.keysWith("opensplit:draft:")).toHaveLength(1);

    const saved = await callTool(w, token, "save_expense", { token: d.token });
    expect(saved.isError).toBeFalsy();
    const post = w.edge.last(`${S}/expenses`);
    expect(post.method).toBe("POST");
    expect(post.headers.get("authorization")).toBe(`Bearer ${DELEGATED}`);
    expect(post.headers.get("idempotency-key")).toMatch(/^mcp_/);
    expect(post.body).toMatchObject({
      groupId: GROUP,
      description: "Fuel",
      currency: "INR",
      amountCents: 100000,
      splitMethod: "equal",
      paidByUserId: ANU,
      payers: [{ userId: ANU, paidCents: 100000 }],
      participants: [{ userId: ME }, { userId: ANU }, { userId: DEV }],
    });

    // Saving the same token again answers the saved expense and posts nothing.
    const again = await callTool(w, token, "save_expense", { token: d.token });
    expect(again.content[0]!.text).toMatch(/^Already saved/);
    expect(writes(w)).toHaveLength(1);
  });

  test("a personal expense needs no group and no people: only the person, paid by them", async () => {
    const { w, token } = await connected();
    const r = await callTool(w, token, "draft_expense", { orgId: ORG, description: "Haircut", amountCents: 50000, currency: "INR" });
    expect(r.isError).toBeFalsy();
    const d = dataOf<{ token: string; where: string; shares: unknown[] }>(r);
    expect(d.where).toBe("personal (only you)");
    expect(d.shares).toEqual([{ name: "You", id: ME, share: "₹500.00" }]);
    await callTool(w, token, "save_expense", { token: d.token });
    expect(w.edge.last(`${S}/expenses`).body).toMatchObject({
      groupId: null,
      amountCents: 50000,
      splitMethod: "equal",
      paidByUserId: ME,
      participants: [{ userId: ME }],
    });
  });

  test("percentage, shares and exact splits, and several payers", async () => {
    const { w, token } = await connected();
    const pct = dataOf<{ shares: Array<{ share: string }> }>(
      await callTool(w, token, "draft_expense", {
        orgId: ORG,
        groupId: GROUP,
        description: "Villa",
        amountCents: 1000,
        payers: [
          { userId: ANU, amountCents: 600 },
          { userId: ME, amountCents: 400 },
        ],
        split: { method: "percentage", people: [{ userId: ANU, percent: 33.33 }, { userId: DEV, percent: 33.33 }, { userId: ME, percent: 33.34 }] },
      }),
    );
    expect(pct.shares.map((s) => s.share)).toEqual(["₹3.34", "₹3.33", "₹3.33"]);
    const shares = dataOf<{ shares: Array<{ share: string }> }>(
      await callTool(w, token, "draft_expense", { orgId: ORG, groupId: GROUP, description: "Boat", amountCents: 900, split: { method: "shares", people: [{ userId: ANU, shares: 2 }, { userId: ME, shares: 1 }] } }),
    );
    expect(shares.shares.map((s) => s.share)).toEqual(["₹3.00", "₹6.00"]);
    const bad = await callTool(w, token, "draft_expense", { orgId: ORG, groupId: GROUP, description: "Boat", amountCents: 900, split: { method: "exact", people: [{ userId: ANU, amountCents: 100 }] } });
    expect(bad.isError).toBe(true);
    expect(bad.content[0]!.text).toMatch(/must equal expense amount/);
    expect(writes(w)).toHaveLength(0);
  });

  test("an itemized bill with tax and a discount: per-person owed, saved as itemized lines", async () => {
    const { w, token } = await connected();
    const r = await callTool(w, token, "draft_expense", {
      orgId: ORG,
      groupId: GROUP,
      description: "Dinner at Toit",
      split: {
        method: "itemized",
        items: [
          { name: "Pizza", totalCents: 90000, shares: [{ userId: ME, mode: "portion", value: 1000 }, { userId: ANU, mode: "portion", value: 2000 }] },
          { name: "Beer", unitCents: 25000, qty: 2, shares: [{ userId: DEV, mode: "portion", value: 1000 }] },
          { name: "Dessert", totalCents: 10000, shares: [{ userId: ME, mode: "exact", value: 4000 }, { userId: DEV, mode: "portion", value: 1000 }] },
        ],
        adjustments: [
          { kind: "tax", percent: 5 },
          { kind: "discount", label: "Happy hour", amountCents: 1000 },
        ],
      },
    });
    expect(r.isError).toBeFalsy();
    const d = dataOf<{ total: string; shares: Array<{ id: string; share: string; lines: string[] }>; addsUpTo: string }>(r);
    // Items 150000; tax 7500; discount −1000: 156500.
    expect(d.total).toBe("₹1,565.00");
    expect(d.addsUpTo).toBe("₹1,565.00");
    const byId = Object.fromEntries(d.shares.map((s) => [s.id, s.share]));
    // Me 34000, Anu 60000, Dev 56000 of 150000 items; +6500 spread by that.
    expect(byId).toEqual({ [ME]: "₹354.73", [ANU]: "₹626.00", [DEV]: "₹584.27" });

    await callTool(w, token, "save_expense", { token: dataOf<{ token: string }>(r).token });
    const body = w.edge.last(`${S}/expenses`).body as { amountCents: number; splitMethod: string; participants: SplitParticipantInput[] };
    expect(body.splitMethod).toBe("itemized");
    expect(body.amountCents).toBe(156500);
    // What projects-worker checks: each person's lines are non-negative and add up, and all of them to the total.
    let sum = 0;
    for (const p of body.participants) {
      for (const it of p.items!) expect(it.amountCents).toBeGreaterThanOrEqual(0);
      sum += p.items!.reduce((n, it) => n + it.amountCents, 0);
    }
    expect(sum).toBe(156500);
    expect(serverSplit(body.amountCents, "itemized", body.participants, undefined, ME).ok).toBe(true);
  });

  test("an item not fully assigned is refused, and nothing is drafted", async () => {
    const { w, token } = await connected();
    const r = await callTool(w, token, "draft_expense", {
      orgId: ORG,
      groupId: GROUP,
      description: "Dinner",
      split: { method: "itemized", items: [{ name: "Wine", totalCents: 5000, shares: [{ userId: ME, mode: "exact", value: 3000 }] }] },
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toMatch(/20\.00 of "Wine" is not assigned/);
    expect(w.kv.keysWith("opensplit:draft:")).toHaveLength(0);
  });

  test("someone outside the group (or, with no group, outside the friends) is refused", async () => {
    const { w, token } = await connected();
    const inGroup = await callTool(w, token, "draft_expense", { orgId: ORG, groupId: GROUP, description: "x", amountCents: 100, split: { method: "equal", people: [ME, "usr_rio"] } });
    expect(inGroup.isError).toBe(true);
    expect(inGroup.content[0]!.text).toMatch(/Not in that group: usr_rio/);
    const noGroup = await callTool(w, token, "draft_expense", { orgId: ORG, description: "x", amountCents: 100, split: { method: "equal", people: [ME, "usr_rio"] } });
    expect(noGroup.isError).toBeFalsy();
    const stranger = await callTool(w, token, "draft_expense", { orgId: ORG, description: "x", amountCents: 100, split: { method: "equal", people: [ME, "usr_zed"] } });
    expect(stranger.content[0]!.text).toMatch(/Not among the person's friends: usr_zed/);
  });

  test("a lapsed draft, an unknown token, or another connection's draft never saves", async () => {
    const { w, token } = await connected();
    const d = dataOf<{ token: string }>(await callTool(w, token, "draft_expense", { orgId: ORG, description: "Tea", amountCents: 100 }));
    const unknown = await callTool(w, token, "save_expense", { token: "drf_" + "0".repeat(32) });
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0]!.text).toMatch(/lapsed/);

    // Another connection's draft under a token this one guessed.
    const key = `opensplit:draft:${d.token}`;
    const stored = JSON.parse(w.kv.entries.get(key)!.value) as { delegationId: string };
    expect(stored.delegationId).toBe(DELEGATION);
    w.kv.entries.get(key)!.value = JSON.stringify({ ...stored, delegationId: "dlg_someoneelse" });
    expect((await callTool(w, token, "save_expense", { token: d.token })).isError).toBe(true);
    w.kv.entries.get(key)!.value = JSON.stringify(stored);

    // Fifteen minutes later it is gone.
    const real = w.kv.now;
    w.kv.now = () => real() + 16 * 60 * 1000;
    expect((await callTool(w, token, "save_expense", { token: d.token })).isError).toBe(true);
    w.kv.now = real;
    expect(writes(w)).toHaveLength(0);
  });

  test("edit_expense drafts the change with before and after; save PATCHes it", async () => {
    const { w, token } = await connected();
    w.edge.on(`PATCH ${S}/expenses/exp_1`, (req) => ok({ expense: expense({ ...(req.body as object), updatedAt: "2026-11-13T00:00:00.000Z" }) }));
    const r = await callTool(w, token, "edit_expense", { orgId: ORG, expenseId: "exp_1", amountCents: 360000 });
    expect(r.isError).toBeFalsy();
    const d = dataOf<{ token: string; total: string; before: { total: string }; shares: Array<{ share: string }> }>(r);
    expect(d.total).toBe("₹3,600.00");
    expect(d.before.total).toBe("₹3,000.00");
    expect(d.shares.map((s) => s.share)).toEqual(["₹1,200.00", "₹1,200.00", "₹1,200.00"]);
    expect(writes(w)).toHaveLength(0);
    await callTool(w, token, "save_expense", { token: d.token });
    const patch = w.edge.last(`${S}/expenses/exp_1`);
    expect(patch.method).toBe("PATCH");
    expect(patch.body).toMatchObject({ amountCents: 360000, splitMethod: "equal", payers: [{ userId: ANU, paidCents: 360000 }] });
  });

  test("an edit draft goes stale when the expense changed since", async () => {
    const w = world();
    const list = [expense()];
    splitsWorld(w, list);
    const { accessToken } = await connect(w, ["splits.read", "splits.write"]);
    const d = dataOf<{ token: string }>(await callTool(w, accessToken, "edit_expense", { orgId: ORG, expenseId: "exp_1", description: "Sunset boat" }));
    list[0] = expense({ updatedAt: "2026-11-14T00:00:00.000Z" });
    const r = await callTool(w, accessToken, "save_expense", { token: d.token });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toMatch(/changed since the draft/);
    expect(writes(w)).toHaveLength(0);
  });

  test("delete, restore and comment call their routes; no tool ever calls a settlement route", async () => {
    const { w, token } = await connected();
    w.edge.on(`DELETE ${S}/expenses/exp_1`, (req) => (req.search.get("restore") === "1" ? ok({ expense: expense() }) : fail(404, "not_found")));
    w.edge.on(`POST ${S}/expenses/exp_1/comments`, () => ok({ comment: { id: "cmt_2" } }, 201));
    expect((await callTool(w, token, "delete_expense", { orgId: ORG, expenseId: "exp_1" })).content[0]!.text).toMatch(/^Deleted "Sunset cruise"/);
    expect((await callTool(w, token, "restore_expense", { orgId: ORG, expenseId: "exp_1" })).content[0]!.text).toMatch(/^Restored/);
    expect(w.edge.last(`${S}/expenses/exp_1`).search.get("restore")).toBe("1");
    expect((await callTool(w, token, "add_comment", { orgId: ORG, expenseId: "exp_1", body: "Paid in cash" })).isError).toBeFalsy();
    expect(w.edge.last(`${S}/expenses/exp_1/comments`).body).toEqual({ body: "Paid in cash" });
    await callTool(w, token, "settle_up_link", { orgId: ORG });
    expect(toolCalls(w).some((c) => c.path.includes("/settlements"))).toBe(false);
  });
});

describe("the math agrees with the app", () => {
  test("itemized owed matches the console's computeItemized", () => {
    const cases: Array<{ items: BillItem[]; adjs: BillAdjustment[] }> = [
      {
        items: [
          { key: "a", name: "A", qtyText: "1", unitText: "", totalText: "100.01", shares: { u1: { mode: "portion", value: 1000 }, u2: { mode: "portion", value: 1000 }, u3: { mode: "portion", value: 1000 } } },
          { key: "b", name: "B", qtyText: "3", unitText: "7.77", totalText: "", shares: { u2: { mode: "pct", value: 2500 }, u3: { mode: "portion", value: 500 } } },
          { key: "c", name: "C", qtyText: "1", unitText: "", totalText: "9.99", shares: { u1: { mode: "exact", value: 333 }, u3: { mode: "portion", value: 2000 } } },
        ],
        adjs: [
          { key: "t", kind: "tax", label: "GST", mode: "pct", valueText: "18" },
          { key: "s", kind: "service", label: "Service", mode: "amount", valueText: "4.5" },
          { key: "d", kind: "discount", label: "Promo", mode: "pct", valueText: "10" },
        ],
      },
      {
        items: [{ key: "a", name: "A", qtyText: "1", unitText: "", totalText: "10", shares: { u1: { mode: "portion", value: 1000 }, u2: { mode: "portion", value: 1000 }, u3: { mode: "portion", value: 1000 } } }],
        adjs: [{ key: "d", kind: "discount", label: "Promo", mode: "amount", valueText: "1" }],
      },
    ];
    for (const { items, adjs } of cases) {
      const theirs = consoleItemized(items, adjs);
      const ours = computeItemized(
        items.map((it) => ({
          name: it.name,
          ...(it.totalText ? { totalCents: Math.round(Number(it.totalText) * 100) } : { unitCents: Math.round(Number(it.unitText) * 100), qty: Number(it.qtyText) }),
          shares: Object.entries(it.shares).map(([userId, s]) => ({ userId, ...s })),
        })),
        adjs.map((a) => ({ kind: a.kind, label: a.label, ...(a.mode === "pct" ? { percent: Number(a.valueText) } : { amountCents: Math.round(Number(a.valueText) * 100) }) })),
      );
      expect(Object.fromEntries(ours.owed)).toEqual(Object.fromEntries(theirs.owed));
      expect(ours.total).toBe(theirs.total);
      expect(ours.problems).toHaveLength(theirs.problems);
      for (const [who, owed] of ours.owed) expect(ours.lines.get(who)!.reduce((n, l) => n + l.amountCents, 0)).toBe(owed);
    }
  });

  test("split-math is projects-worker's computeExpenseSplit", () => {
    const people = ["usr_c", "usr_a", "usr_b"];
    for (const amount of [1, 2, 100, 1001, 99999, 314159]) {
      const inputs: Array<[Parameters<typeof serverSplit>[1], SplitParticipantInput[]]> = [
        ["equal", people.map((userId) => ({ userId }))],
        ["percentage", people.map((userId, i) => ({ userId, percentage: [33.33, 33.33, 33.34][i]! }))],
        ["shares", people.map((userId, i) => ({ userId, shares: [1, 2.5, 0.5][i]! }))],
      ];
      for (const [method, participants] of inputs) {
        expect(computeExpenseSplit(amount, method, participants, undefined, "usr_a")).toEqual(serverSplit(amount, method, participants, undefined, "usr_a"));
      }
    }
  });
});
