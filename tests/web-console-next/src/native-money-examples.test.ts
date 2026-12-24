/**
 * The money rules the iPhone and Android apps repeat in Swift and Kotlin, as
 * worked examples in one file: apps/native/shared/money-examples.json. This
 * test holds the website and server to it; SplitMathTests.swift and
 * SplitMathTest.kt hold the two apps to it. After changing a rule on purpose:
 *   UPDATE_EXAMPLES=1 pnpm --filter @saas/web-console-next-tests test native-money
 */
import type { SplitExpense, SplitMethod, SplitParticipantInput } from "@saas/contracts/splits";
import { evalAmount } from "@web-console-next/lib/amount-expr";
import { balanceBreakdown } from "@web-console-next/lib/balance-breakdown";
import { budgetLimitFromInput, budgetProgress } from "@web-console-next/lib/budgets";
import { shareRows } from "@web-console-next/lib/insights";
import { computeItemized, type BillAdjustment, type BillItem, type ItemShare } from "@web-console-next/lib/itemized";
import { buildSeries } from "@web-console-next/components/splits/home-insights";
import { computeExpenseSplit } from "../../../apps/projects-worker/src/splits/math";

// This package has no Node types, so the few Node calls used here are typed by hand.
const fs = (await import("node:fs" as string)) as { readFileSync(p: string, e: "utf8"): string; writeFileSync(p: string, s: string): void };
const node = (globalThis as unknown as { process: { cwd(): string; env: Record<string, string | undefined> } }).process;
const FILE = `${node.cwd()}/../../apps/native/shared/money-examples.json`;
const NOW = new Date(2026, 11, 24, 12);

const split = (total: number, method: SplitMethod, people: SplitParticipantInput[]) => {
  const r = computeExpenseSplit(total, method, people, undefined, people[0]!.userId);
  return { total, method, people, owed: r.ok ? Object.fromEntries(r.shares.map((s) => [s.userId, s.owedCents])) : null };
};
const portion = (value = 1000): ItemShare => ({ mode: "portion", value });
const item = (key: string, qtyText: string, unitText: string, totalText: string, shares: Record<string, ItemShare>): BillItem => ({ key, name: key, qtyText, unitText, totalText, shares });
const adj = (kind: BillAdjustment["kind"], mode: BillAdjustment["mode"], valueText: string): BillAdjustment => ({ key: kind, kind, label: kind, mode, valueText });
const bill = (items: BillItem[], adjustments: BillAdjustment[]) => {
  const r = computeItemized(items, adjustments);
  return { items, adjustments, owed: Object.fromEntries(r.owed), subtotal: r.subtotal, total: r.total, problems: r.problems };
};
const spend = (id: string, day: string, category: SplitExpense["category"], payer: string, owed: Record<string, number>, over: Partial<SplitExpense> = {}): SplitExpense => {
  const amountCents = Object.values(owed).reduce((a, b) => a + b, 0);
  return {
    id, orgId: "o", groupId: "g", description: id, category, currency: "INR", amountCents, splitMethod: "exact", paidByUserId: payer,
    expenseDate: day, notes: null, receiptUrl: null, recurringRuleId: null, status: "finalized", createdBy: payer, deletedAt: null,
    createdAt: `${day}T10:00:00.000Z`, updatedAt: `${day}T10:00:00.000Z`, payers: [{ userId: payer, paidCents: amountCents }],
    shares: Object.entries(owed).map(([userId, owedCents]) => ({ userId, owedCents, shareInput: null })), ...over,
  };
};

const expenses = [
  spend("lunch", "2026-12-24", "food", "me", { me: 5000, asha: 5000 }),
  spend("cab", "2026-12-02", "transport", "asha", { me: 2333, asha: 2334, ben: 2333 }),
  spend("rent", "2026-11-05", "lodging", "ben", { me: 90000, ben: 90000 }),
  spend("groceries", "2026-09-30", "groceries", "me", { me: 1999, ben: 2000 }),
  spend("old", "2025-06-15", "food", "me", { me: 700, asha: 700 }),
  spend("dollars", "2026-12-10", "food", "me", { me: 900, asha: 900 }, { currency: "USD" }),
  spend("open", "2026-12-20", "food", "asha", { me: 800, asha: 800 }, { status: "open" }),
  spend("two paid", "2026-12-12", "entertainment", "me", { me: 1000, asha: 1001, ben: 1000 }, { payers: [{ userId: "me", paidCents: 2000 }, { userId: "asha", paidCents: 1001 }] }),
];
const rows = shareRows(expenses, "me", "INR");

const examples = JSON.parse(JSON.stringify({
  note: "Made by tests/web-console-next/src/native-money-examples.test.ts. Read by the website, iPhone and Android tests. Don't edit by hand.",
  now: "2026-12-24",
  amounts: ["450", "12.5", ".5", "450+80", "1000−150", "3×120", "1200÷3", "100+2×50", "100−90÷3", "100÷3", "0.1+0.2", "450+", "", "5÷0", "5−9", "19.99×3"].map((text) => ({ text, cents: evalAmount(text).cents })),
  splits: [
    split(1000, "equal", [{ userId: "usr_c" }, { userId: "usr_a" }, { userId: "usr_b" }]),
    split(100001, "equal", [{ userId: "usr_a" }, { userId: "frn_z" }]),
    split(1000, "shares", [{ userId: "usr_a", shares: 1 }, { userId: "usr_b", shares: 1 }, { userId: "usr_c", shares: 1 }]),
    split(10001, "shares", [{ userId: "usr_a", shares: 1 }, { userId: "usr_b", shares: 2 }, { userId: "usr_c", shares: 4 }]),
    split(999, "percentage", [{ userId: "usr_a", percentage: 60 }, { userId: "usr_b", percentage: 40 }]),
    split(10007, "percentage", [{ userId: "usr_b", percentage: 33.33 }, { userId: "usr_a", percentage: 33.33 }, { userId: "usr_c", percentage: 33.34 }]),
    split(1000, "percentage", [{ userId: "usr_a", percentage: 60 }, { userId: "usr_b", percentage: 30 }]),
    split(1000, "exact", [{ userId: "usr_a", exactCents: 600 }, { userId: "usr_b", exactCents: 400 }]),
    split(1000, "exact", [{ userId: "usr_a", exactCents: 600 }, { userId: "usr_b", exactCents: 300 }]),
  ],
  bills: [
    bill([item("curry", "1", "620", "", { me: portion(), asha: portion() }), item("thali", "2", "390", "", { ben: portion(2000), me: portion() })], [adj("tax", "pct", "5"), adj("discount", "amount", "100")]),
    bill([item("wine", "1", "", "1000", { me: { mode: "pct", value: 2500 }, asha: { mode: "exact", value: 30000 }, ben: portion() })], [adj("service", "pct", "10")]),
    bill([item("soda", "3", "33.33", "", { me: portion(), asha: portion(500), ben: portion(250) })], []),
    bill([item("nobody", "1", "100", "", {}), item("no price", "1", "", "", { me: portion() })], []),
    bill([item("too much", "1", "100", "", { me: { mode: "exact", value: 12000 } })], []),
  ],
  expenses,
  series: (["1M", "3M", "6M", "1Y", "All"] as const).map((range) => ({ range, values: buildSeries(range, NOW, rows.map((r) => ({ date: r.day, cents: r.cents }))).points.map((p) => p.value) })),
  budgets: ([["all", 10000], ["food", 4000], ["transport", 2333], ["lodging", 5000]] as const).map(([category, limitCents]) => ({ category, ...budgetProgress(rows, category, limitCents, NOW) })),
  limits: ["6000", "6,000.50", "0", "", "12.345", "abc"].map((text) => ({ text, cents: budgetLimitFromInput(text) })),
  breakdowns: ["asha", "ben"].map((other) => ({
    other, rows: balanceBreakdown({ expenses, payments: [], me: "me", other, currency: "INR", expectedCents: 0, mayBeIncomplete: false }).rows.filter((r) => r.kind === "expense").map((r) => ({ id: r.id, cents: r.cents })),
  })),
}));

it("matches the examples the phone apps are held to", () => {
  if (node.env.UPDATE_EXAMPLES) fs.writeFileSync(FILE, JSON.stringify(examples, null, 1) + "\n");
  expect(examples).toEqual(JSON.parse(fs.readFileSync(FILE, "utf8")));
});
