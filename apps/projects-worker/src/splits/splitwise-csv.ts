/**
 * Splitwise group CSV ("Export as spreadsheet") ⇄ OpenSplit.
 *
 * The file looks like:
 *
 *   Date,Description,Category,Cost,Currency,Alice,Bob,Carol
 *   (optional blank line)
 *   2026-01-05,Dinner,Dining out,60.00,USD,40.00,-20.00,-20.00
 *   2026-01-06,Alice paid Bob,Payment,20.00,USD,20.00,-20.00,0.00
 *   ...
 *   2026-01-31,Total balance, , ,USD,40.00,-20.00,-20.00
 *
 * Each person column is how that row moved that person's balance (positive =
 * they are owed more). The file does not say who paid and who owed separately,
 * so expenses are rebuilt as one split that produces exactly the same per-person
 * net — balances always match Splitwise, the paid/owed breakdown may not.
 *
 * Pure functions only (no DB), so they are easy to test.
 */
import type { SplitExpenseCategory } from "@saas/contracts/splits";

// ── CSV ──────────────────────────────────────────────────────────────────────

/** RFC 4180 CSV: quoted fields, doubled quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function csvField(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** "12.34" / "-1,234.50" / "" → cents. Returns null when not a number. */
export function toCents(raw: string): number | null {
  const t = raw.trim().replace(/,/g, "");
  if (t === "") return 0;
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Math.round(Number.parseFloat(t) * 100);
}

// ── Parsing a Splitwise export ───────────────────────────────────────────────

export interface SplitwiseRow {
  line: number;
  date: string; // YYYY-MM-DD
  description: string;
  category: string; // Splitwise's label
  costCents: number;
  currency: string;
  isPayment: boolean;
  nets: Record<string, number>; // member name → cents
}

export interface ParsedSplitwiseCsv {
  members: string[];
  rows: SplitwiseRow[];
  /** Splitwise's own "Total balance" row, per currency, when present. */
  totals: Record<string, Record<string, number>>;
  warnings: string[];
}

export class SplitwiseCsvError extends Error {}

const FIXED = ["date", "description", "category", "cost", "currency"];

export function parseSplitwiseCsv(text: string): ParsedSplitwiseCsv {
  const all = parseCsv(text);
  const headerIdx = all.findIndex((r) => r.some((c) => c.trim() !== ""));
  if (headerIdx < 0) throw new SplitwiseCsvError("The file is empty.");
  const header = all[headerIdx]!.map((h) => h.trim());
  const lower = header.map((h) => h.toLowerCase());
  for (let i = 0; i < FIXED.length; i++) {
    if (lower[i] !== FIXED[i]) {
      throw new SplitwiseCsvError(
        "This doesn't look like a Splitwise export. The first columns should be Date, Description, Category, Cost, Currency.",
      );
    }
  }
  const members = header.slice(FIXED.length).filter((m) => m !== "");
  if (members.length === 0) throw new SplitwiseCsvError("The file has no people columns after Currency.");
  if (new Set(members).size !== members.length) {
    throw new SplitwiseCsvError("Two people in the file have the same name. Rename one in Splitwise and export again.");
  }

  const rows: SplitwiseRow[] = [];
  const totals: Record<string, Record<string, number>> = {};
  const warnings: string[] = [];

  for (let r = headerIdx + 1; r < all.length; r++) {
    const cells = all[r]!;
    const line = r + 1;
    if (cells.every((c) => c.trim() === "")) continue;
    const [date = "", description = "", category = "", cost = "", currency = ""] = cells.map((c) => c.trim());
    const nets: Record<string, number> = {};
    let bad = false;
    members.forEach((m, i) => {
      const v = toCents(cells[FIXED.length + i] ?? "");
      if (v === null) bad = true;
      else nets[m] = v;
    });
    if (bad) {
      warnings.push(`Line ${line}: a person's amount isn't a number, so the row was skipped.`);
      continue;
    }
    const cur = (currency || "USD").toUpperCase();

    if (/^total balance$/i.test(description)) {
      totals[cur] = nets;
      continue;
    }
    if (!/^\d{4}-\d{2}-\d{2}/.test(date)) {
      warnings.push(`Line ${line}: "${date}" isn't a YYYY-MM-DD date, so the row was skipped.`);
      continue;
    }
    const costCents = toCents(cost);
    if (costCents === null) {
      warnings.push(`Line ${line}: the cost "${cost}" isn't a number, so the row was skipped.`);
      continue;
    }
    const sum = Object.values(nets).reduce((a, b) => a + b, 0);
    if (Math.abs(sum) > members.length) {
      warnings.push(`Line ${line}: the people's amounts don't add up to zero, so the row was skipped.`);
      continue;
    }
    if (Object.values(nets).every((v) => v === 0)) continue; // nobody affected (e.g. deleted placeholder)
    rows.push({
      line,
      date: date.slice(0, 10),
      description: description || (category.toLowerCase() === "payment" ? "Payment" : "Expense"),
      category,
      costCents: Math.abs(costCents),
      currency: cur,
      isPayment: category.trim().toLowerCase() === "payment",
      nets: fixRounding(nets),
    });
  }
  return { members, rows, totals, warnings };
}

/** Splitwise rounds each cell; push any ±1¢ drift onto the largest magnitude so the row sums to 0. */
function fixRounding(nets: Record<string, number>): Record<string, number> {
  const sum = Object.values(nets).reduce((a, b) => a + b, 0);
  if (sum === 0) return nets;
  const out = { ...nets };
  const biggest = Object.keys(out).sort((a, b) => Math.abs(out[b]!) - Math.abs(out[a]!))[0]!;
  out[biggest] = out[biggest]! - sum;
  return out;
}

// ── Rebuilding OpenSplit records from a row ──────────────────────────────────

export interface RebuiltExpense {
  kind: "expense";
  amountCents: number;
  payers: Array<{ userId: string; paidCents: number }>;
  participants: Array<{ userId: string; exactCents: number }>;
}
export interface RebuiltPayments {
  kind: "payments";
  payments: Array<{ fromUserId: string; toUserId: string; amountCents: number }>;
}

/**
 * Turn one row into an OpenSplit expense (exact split) or payments, such that
 * every person's net change is exactly the row's value.
 *
 * Expense: the person with the largest gain paid; other gainers paid what they
 * gained; losers owe what they lost; the main payer owes the rest of the cost.
 */
export function rebuildRow(row: SplitwiseRow, idOf: (name: string) => string): RebuiltExpense | RebuiltPayments {
  const entries = Object.entries(row.nets).filter(([, v]) => v !== 0);
  const gainers = entries.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const losers = entries.filter(([, v]) => v < 0).sort((a, b) => a[1] - b[1]);

  if (row.isPayment) {
    // Pair largest gainer (payer) with largest loser (receiver) until all settled.
    const payments: RebuiltPayments["payments"] = [];
    const g = gainers.map(([n, v]) => [n, v] as [string, number]);
    const l = losers.map(([n, v]) => [n, -v] as [string, number]);
    let i = 0;
    let j = 0;
    while (i < g.length && j < l.length) {
      const amt = Math.min(g[i]![1], l[j]![1]);
      if (amt > 0) payments.push({ fromUserId: idOf(g[i]![0]), toUserId: idOf(l[j]![0]), amountCents: amt });
      g[i]![1] -= amt;
      l[j]![1] -= amt;
      if (g[i]![1] === 0) i++;
      if (l[j]![1] === 0) j++;
    }
    return { kind: "payments", payments };
  }

  const gained = gainers.reduce((a, [, v]) => a + v, 0);
  const amountCents = Math.max(row.costCents, gained);
  const [mainName, mainNet] = gainers[0]!;
  const others = gainers.slice(1);
  const mainPaid = amountCents - others.reduce((a, [, v]) => a + v, 0);
  const payers = [
    { userId: idOf(mainName), paidCents: mainPaid },
    ...others.map(([n, v]) => ({ userId: idOf(n), paidCents: v })),
  ];
  const participants = losers.map(([n, v]) => ({ userId: idOf(n), exactCents: -v }));
  const mainOwes = mainPaid - mainNet;
  if (mainOwes > 0) participants.push({ userId: idOf(mainName), exactCents: mainOwes });
  return { kind: "expense", amountCents, payers, participants };
}

/** Map Splitwise category labels onto OpenSplit's seven categories. */
export function mapCategory(label: string): SplitExpenseCategory {
  const l = label.toLowerCase();
  if (/grocer/.test(l)) return "groceries";
  if (/dining|food|restaurant|liquor|drink|coffee/.test(l)) return "food";
  if (/taxi|car|gas|fuel|parking|bus|train|plane|bicycle|transport|flight/.test(l)) return "transport";
  if (/hotel|lodging/.test(l)) return "lodging";
  if (/rent|mortgage|electric|heat|water|tv|phone|internet|utilit|trash|cleaning|household|furniture|maintenance|insurance/.test(l))
    return "utilities";
  if (/entertain|movie|game|music|sport|concert/.test(l)) return "entertainment";
  return "general";
}

// ── Writing a Splitwise-format export ────────────────────────────────────────

const CATEGORY_LABEL: Record<SplitExpenseCategory, string> = {
  food: "Dining out",
  groceries: "Groceries",
  transport: "Taxi",
  lodging: "Hotel",
  utilities: "Utilities - Other",
  entertainment: "Entertainment - Other",
  general: "General",
};

export interface ExportLine {
  date: string;
  description: string;
  category: SplitExpenseCategory | "payment";
  amountCents: number;
  currency: string;
  nets: Record<string, number>; // userId → cents
}

/** Splitwise-shaped CSV with one column per member and a Total balance row per currency. */
export function toSplitwiseCsv(members: Array<{ userId: string; name: string }>, lines: ExportLine[]): string {
  const cents = (v: number) => (v / 100).toFixed(2);
  const out = [["Date", "Description", "Category", "Cost", "Currency", ...members.map((m) => m.name)].map(csvField).join(",")];
  out.push("");
  const totals = new Map<string, Map<string, number>>();
  const sorted = [...lines].sort((a, b) => a.date.localeCompare(b.date));
  for (const l of sorted) {
    const t = totals.get(l.currency) ?? new Map<string, number>();
    totals.set(l.currency, t);
    out.push(
      [
        l.date.slice(0, 10),
        l.description,
        l.category === "payment" ? "Payment" : CATEGORY_LABEL[l.category],
        cents(l.amountCents),
        l.currency,
        ...members.map((m) => {
          const v = l.nets[m.userId] ?? 0;
          t.set(m.userId, (t.get(m.userId) ?? 0) + v);
          return cents(v);
        }),
      ]
        .map(csvField)
        .join(","),
    );
  }
  out.push("");
  const lastDate = sorted.at(-1)?.date.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
  for (const [cur, t] of totals) {
    out.push(
      [lastDate, "Total balance", " ", " ", cur, ...members.map((m) => cents(t.get(m.userId) ?? 0))].map(csvField).join(","),
    );
  }
  return out.join("\n") + "\n";
}
