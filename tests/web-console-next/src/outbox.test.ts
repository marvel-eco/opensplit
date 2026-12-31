import type { CreateSplitExpenseRequest, SplitExpense } from "@saas/contracts/splits";
import { dropItem, isSolo, loadOutbox, newExpenseId, outboxRow, retryDelay, sendFailure, storeItem, withWaiting, type OutboxItem } from "@/lib/outbox";
import { landing, type Showing } from "@/lib/save-landing";

function memory() {
  const m = new Map<string, string>();
  return {
    m,
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

const payload = (over: Partial<CreateSplitExpenseRequest> = {}): CreateSplitExpenseRequest => ({
  description: "Lunch",
  currency: "INR",
  amountCents: 1000,
  splitMethod: "equal",
  paidByUserId: "me",
  participants: ["me", "asha", "ben"].map((userId) => ({ userId })),
  ...over,
});
const item = (over: Partial<OutboxItem> = {}): OutboxItem => ({
  id: "exp_00112233445566778899aabb",
  orgId: "org_1",
  payload: payload(),
  billId: null,
  recurring: null,
  state: "saving",
  reason: "",
  tries: 0,
  createdAt: "2026-12-31T10:00:00.000Z",
  ...over,
});

describe("the outbox in the browser's storage", () => {
  it("gives back what was waiting, oldest first, ready to be sent again", () => {
    const store = memory();
    storeItem("u1", item({ id: "exp_b", createdAt: "2026-12-31T11:00:00.000Z", state: "waiting", tries: 4, reason: "no internet" }), store);
    storeItem("u1", item({ id: "exp_a" }), store);
    expect(loadOutbox("u1", store).map((i) => [i.id, i.state, i.tries, i.reason])).toEqual([
      ["exp_a", "saving", 0, ""],
      ["exp_b", "saving", 0, ""],
    ]);
  });

  it("keeps a refusal as it is: sending it unchanged would be refused again", () => {
    const store = memory();
    storeItem("u1", item({ state: "refused", reason: "You left this group" }), store);
    expect(loadOutbox("u1", store)[0]).toMatchObject({ state: "refused", reason: "You left this group" });
  });

  it("belongs to one account, and skips what it can't read", () => {
    const store = memory();
    storeItem("u1", item(), store);
    storeItem("u2", item({ id: "exp_other" }), store);
    store.setItem("opensplit.outbox.u1.exp_cut", '{"id":"exp_cut","pay');
    store.setItem("opensplit.outbox.u1.exp_odd", "null");
    expect(loadOutbox("u1", store).map((i) => i.id)).toEqual([item().id]);
    dropItem("u1", item().id, store);
    expect(loadOutbox("u1", store)).toEqual([]);
    expect(loadOutbox("u2", store)).toHaveLength(1);
  });

  it("does without storage", () => {
    const blocked = { ...memory(), getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } };
    expect(() => storeItem("u1", item(), blocked)).not.toThrow();
    expect(loadOutbox("u1", null)).toEqual([]);
  });

  it("makes ids the server accepts, never the same twice", () => {
    const ids = new Set(Array.from({ length: 200 }, newExpenseId));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^exp_[0-9a-f]{20,32}$/);
  });
});

describe("a send that failed", () => {
  it.each([
    [new TypeError("Failed to fetch"), "retry"],
    [{ status: 500 }, "retry"],
    [{ status: 503 }, "retry"],
    [{ status: 401 }, "retry"],
    [{ status: 429 }, "retry"],
    [{ status: 409, code: "idempotency_conflict" }, "retry"],
    [{ status: 409, code: "conflict" }, "refused"],
    [{ status: 400 }, "refused"],
    [{ status: 403 }, "refused"],
    [{ status: 404 }, "refused"],
    [{ status: 422 }, "refused"],
  ])("%p: %s", (err, what) => expect(sendFailure(err)).toBe(what));

  it("waits longer and longer, up to two minutes", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 50].map((n) => retryDelay(n) / 1000)).toEqual([2, 4, 8, 16, 32, 64, 120, 120, 120]);
  });
});

describe("the row of a split that is still saving", () => {
  it("has the shares the server will work out, odd cent and all", () => {
    const row = outboxRow(item(), "me");
    expect(row.shares.map((s) => [s.userId, s.owedCents])).toEqual([["asha", 334], ["ben", 333], ["me", 333]]);
    expect(row).toMatchObject({ id: item().id, status: "finalized", payers: [{ userId: "me", paidCents: 1000 }], paidByUserId: "me" });
  });

  it("stays an open split when it is one", () => {
    const row = outboxRow(item({ payload: payload({ status: "open", splitMethod: "exact", participants: [{ userId: "me", exactCents: 200 }] }) }), "me");
    expect([row.status, row.shares[0]!.owedCents]).toEqual(["open", 200]);
  });

  it("goes on top of the list it belongs to, until the server's list has it", () => {
    const old = { id: "exp_old", groupId: null } as SplitExpense;
    const row = outboxRow(item(), "me");
    expect(withWaiting([old], [row], () => true).map((e) => e.id)).toEqual([row.id, "exp_old"]);
    expect(withWaiting([old, { ...row }], [row], () => true)).toHaveLength(2);
    const list = [old];
    expect(withWaiting(list, [row], () => false)).toBe(list);
  });

  it("knows spending of your own", () => {
    expect(isSolo(payload({ participants: [{ userId: "me" }] }), "me")).toBe(true);
    expect(isSolo(payload(), "me")).toBe(false);
    expect(isSolo(payload({ participants: [{ userId: "me" }], paidByUserId: "asha" }), "me")).toBe(false);
    expect(isSolo(payload({ participants: [{ userId: "me" }], payers: [{ userId: "me", paidCents: 500 }, { userId: "asha", paidCents: 500 }] }), "me")).toBe(false);
  });
});

describe("where the window goes on Save", () => {
  const home: Showing = { tab: "friends", groupId: null, friendId: null, eventId: null, covered: false };
  const to = (over: Partial<CreateSplitExpenseRequest>, showing: Partial<Showing> = {}, known = true) =>
    landing(outboxRow(item({ payload: payload(over) }), "me"), "me", { ...home, ...showing }, () => known);
  const two = [{ userId: "me" }, { userId: "asha" }];

  it("stays when the page behind lists the split", () => {
    expect(to({ groupId: "g1" }, { tab: "group", groupId: "g1" })).toBeNull();
    expect(to({}, { tab: "all" })).toBeNull();
    expect(to({}, { tab: "friend", friendId: "ben" })).toBeNull();
    expect(to({ groupId: "g1", eventId: "e1" }, { tab: "group", groupId: "g1", eventId: "e1" })).toBeNull();
  });

  it("otherwise opens its group, the one person, or all expenses", () => {
    expect(to({ groupId: "g1" })).toEqual({ page: "group", id: "g1" });
    expect(to({ groupId: "g1" }, { tab: "group", groupId: "g2" })).toEqual({ page: "group", id: "g1" });
    expect(to({ groupId: "g1" }, { tab: "group", groupId: "g1", eventId: "e1" })).toEqual({ page: "group", id: "g1" });
    expect(to({ participants: two })).toEqual({ page: "friend", id: "asha" });
    expect(to({ participants: two }, { tab: "friend", friendId: "ben" })).toEqual({ page: "friend", id: "asha" });
    expect(to({ participants: two }, {}, false)).toEqual({ page: "all" });
    expect(to({})).toEqual({ page: "all" });
  });

  it("opens the page when something covers it", () => {
    expect(to({ groupId: "g1" }, { tab: "group", groupId: "g1", covered: true })).toEqual({ page: "group", id: "g1" });
  });
});
