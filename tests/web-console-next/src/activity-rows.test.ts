import type { SplitActivityItem } from "@saas/contracts/splits";
import { activityDay, activityRow, needsExpense, type ActivityContext } from "@web-console-next/lib/activity-rows";

const names: Record<string, string> = { usr_me: "Alex Roy", usr_b: "Ben Shaw", usr_c: "Chitra Nair" };
const ctx: ActivityContext = { me: "usr_me", myNames: new Set(["Alex Roy"]), nameOf: (id) => names[id] };

/** As every server sends it; the tests add OL-18's fields where they are about them. */
const base: SplitActivityItem = {
  id: "act_1", kind: "expense", groupId: "g1", groupName: "Goa trip", expenseId: "e1", title: 'Ben Shaw added "Fuel"', subtitle: "in Goa trip",
  currency: "INR", amountCents: 1000, actorUserId: "usr_b", actorName: "Ben Shaw", createdAt: "2026-12-20T10:00:00.000Z",
};
const payment: SplitActivityItem = { ...base, kind: "settlement", expenseId: null, title: "Ben Shaw paid Alex Roy" };
const comment: SplitActivityItem = { ...base, kind: "comment", title: "Ben Shaw commented", subtitle: "Too much?", currency: null, amountCents: null };

describe("an expense", () => {
  const item = { ...base, expenseTitle: "Fuel", category: "transport" as const };

  it("says what you owe, with the person who added it", () => {
    expect(activityRow({ ...item, myNetCents: -300 }, ctx)).toEqual({
      icon: { kind: "expense", category: "transport" }, title: "Fuel", subtitle: "Ben added · Goa trip",
      person: { id: "usr_b", name: "Ben Shaw" }, money: { label: "you owe", cents: 300, currency: "INR", tone: "owe" },
    });
  });

  it("says what you get back, with no picture when you added it", () => {
    const row = activityRow({ ...item, actorUserId: "usr_me", actorName: "Alex Roy", groupName: null, myNetCents: 700 }, ctx);
    expect(row).toMatchObject({ subtitle: "You added", person: null, money: { label: "you get back", cents: 700, tone: "get" } });
  });

  it("shows the plain total when nothing is owed", () => {
    expect(activityRow({ ...item, myNetCents: 0 }, ctx).money).toEqual({ label: null, cents: 1000, currency: "INR", tone: "quiet" });
  });
});

describe("a payment", () => {
  const ids = { fromUserId: "usr_b", fromName: "Ben Shaw", toUserId: "usr_me", toName: "Alex Roy" };

  it("someone made to you reads as theirs, even recorded by you", () => {
    for (const actorUserId of ["usr_me", "usr_b"]) {
      const row = activityRow({ ...payment, ...ids, actorUserId }, ctx);
      expect(row).toMatchObject({ title: "Ben paid you", money: { label: "you received", cents: 1000, tone: "plain" }, person: null });
    }
  });

  it("you made, and one between two others", () => {
    expect(activityRow({ ...payment, ...ids, fromUserId: "usr_me", toUserId: "usr_b" }, ctx)).toMatchObject({ title: "You paid Ben", money: { label: "you paid" } });
    expect(activityRow({ ...payment, ...ids, toUserId: "usr_c" }, ctx)).toMatchObject({ title: "Ben paid Chitra", money: { label: null, tone: "quiet" } });
  });

  it("reads right from an old response too, where the actor is whoever recorded it", () => {
    expect(activityRow({ ...payment, actorUserId: "usr_me" }, ctx)).toMatchObject({ title: "Ben paid you", money: { label: "you received" } });
    expect(activityRow({ ...payment, title: "Alex Roy paid Ben Shaw", actorName: "Alex Roy", actorUserId: "usr_b" }, ctx)).toMatchObject({ title: "You paid Ben", money: { label: "you paid" } });
  });
});

describe("a comment", () => {
  it("never repeats what you owe on its expense", () => {
    const owed = { title: "Fuel", category: "transport" as const, myNetCents: -300 };
    expect(activityRow({ ...comment, expenseTitle: "Fuel" }, { ...ctx, expense: owed })).toEqual({
      icon: { kind: "comment" }, title: "Fuel", subtitle: "Ben: Too much?", person: { id: "usr_b", name: "Ben Shaw" }, money: null,
    });
    expect(activityRow(comment, { ...ctx, expense: owed })).toMatchObject({ title: "Fuel", money: null });
    expect(activityRow(comment, ctx)).toMatchObject({ title: "Comment", money: null });
  });
});

describe("an old response, without OL-18's fields", () => {
  it("goes by the loaded expense", () => {
    const row = activityRow(base, { ...ctx, expense: { title: "Fuel", category: "transport", myNetCents: -300 } });
    expect(row).toMatchObject({ title: "Fuel", icon: { category: "transport" }, money: { label: "you owe", cents: 300 } });
  });

  it("goes by the sentence and the total when the expense isn't loaded", () => {
    const row = activityRow({ ...base, title: 'Ben Shaw added "The "good" rice"' }, ctx);
    expect(row).toMatchObject({ title: 'The "good" rice', icon: { category: "general" }, money: { label: null, cents: 1000 } });
  });

  it("is told apart, so only it waits for the expenses", () => {
    expect([needsExpense(base), needsExpense(comment), needsExpense(payment)]).toEqual([true, true, false]);
    expect(needsExpense({ ...base, expenseTitle: "Fuel" })).toBe(false);
  });
});

describe("activityDay", () => {
  const now = new Date(2026, 11, 24, 9);
  const at = (...a: [number, number, number, number]) => activityDay(new Date(...a).toISOString(), now);
  it("names today and yesterday, then gives the date, with another year's year", () => {
    expect(at(2026, 11, 24, 0)).toBe("Today");
    expect(at(2026, 11, 23, 23)).toBe("Yesterday");
    expect(at(2026, 11, 22, 23)).toMatch(/22/);
    expect(at(2026, 11, 22, 23)).not.toMatch(/2026/);
    expect(at(2025, 11, 22, 23)).toMatch(/2025/);
  });
});
