// Itemized bills, as the console computes them
// (apps/web-console-next/src/lib/itemized.ts), on structured input instead of
// form text:
//
//  - an item has people on it, each with a share:
//      portion: value ×1000 (½ = 500, 1 = 1000, 2 = 2000)
//      pct:     basis points of the item (25% = 2500)
//      exact:   cents
//    exact and percent amounts come off the top; people on portions share
//    what is left in proportion to their portions;
//  - tax / service / discount lines apply to the items subtotal and are
//    spread by what each person had;
//  - all money is integer cents, rounded by largest remainder so every split
//    adds up exactly.

export type ShareMode = "portion" | "pct" | "exact";
export type AdjustmentKind = "tax" | "service" | "discount";

export interface ItemShareInput {
  userId: string;
  mode: ShareMode;
  value: number;
}

export interface ItemInput {
  name: string;
  /** The line total; wins over qty × unitCents. */
  totalCents?: number | undefined;
  unitCents?: number | undefined;
  qty?: number | undefined;
  shares: ItemShareInput[];
}

export interface AdjustmentInput {
  kind: AdjustmentKind;
  label?: string | undefined;
  /** A percent of the items subtotal (18 is 18%) … */
  percent?: number | undefined;
  /** … or an amount in cents. Always positive; a discount is taken off. */
  amountCents?: number | undefined;
}

/** Split `total` across weights so the parts sum exactly (largest remainder; the console's allocate). */
export function allocate(total: number, weights: Array<[string, number]>): Map<string, number> {
  const out = new Map<string, number>();
  const sum = weights.reduce((a, [, w]) => a + w, 0);
  if (sum <= 0 || total === 0) {
    weights.forEach(([k]) => out.set(k, 0));
    return out;
  }
  const raw = weights.map(([k, w]) => ({ k, exact: (total * w) / sum }));
  let given = 0;
  for (const r of raw) {
    const floor = Math.floor(r.exact);
    out.set(r.k, floor);
    given += floor;
  }
  const order = [...raw].sort((a, b) => b.exact - Math.floor(b.exact) - (a.exact - Math.floor(a.exact)));
  for (let i = 0; i < total - given; i++) {
    const k = order[i % order.length]!.k;
    out.set(k, out.get(k)! + 1);
  }
  return out;
}

export function itemTotal(item: ItemInput): number | null {
  if (typeof item.totalCents === "number") return item.totalCents >= 0 ? Math.round(item.totalCents) : null;
  if (typeof item.unitCents !== "number" || item.unitCents < 0) return null;
  const qty = item.qty ?? 1;
  if (!Number.isFinite(qty) || qty <= 0) return null;
  return Math.round(item.unitCents * qty);
}

/** Each person's part of one item, and what is still unassigned (negative = over). */
export function itemAmounts(item: ItemInput): { amounts: Map<string, number>; gap: number; total: number | null } {
  const total = itemTotal(item);
  const amounts = new Map<string, number>();
  if (total === null) return { amounts, gap: 0, total };
  let fixed = 0;
  const portions: Array<[string, number]> = [];
  for (const s of item.shares) {
    if (s.mode === "exact") {
      amounts.set(s.userId, s.value);
      fixed += s.value;
    } else if (s.mode === "pct") {
      const v = Math.round((total * s.value) / 10000);
      amounts.set(s.userId, v);
      fixed += v;
    } else portions.push([s.userId, s.value]);
  }
  const rest = total - fixed;
  if (portions.length > 0 && rest > 0) {
    for (const [k, v] of allocate(rest, portions)) amounts.set(k, v);
    return { amounts, gap: 0, total };
  }
  portions.forEach(([k]) => amounts.set(k, 0));
  return { amounts, gap: rest, total };
}

/** Signed cents of one adjustment line against the subtotal (a discount is negative); null when it is malformed. */
export function adjustmentAmount(a: AdjustmentInput, subtotal: number): number | null {
  let cents: number;
  if (typeof a.percent === "number" && a.amountCents === undefined) {
    if (!Number.isFinite(a.percent) || a.percent < 0) return null;
    cents = Math.round((subtotal * a.percent) / 100);
  } else if (typeof a.amountCents === "number" && a.percent === undefined) {
    if (!Number.isFinite(a.amountCents) || a.amountCents < 0) return null;
    cents = Math.round(a.amountCents);
  } else return null;
  return a.kind === "discount" ? -cents : cents;
}

export interface ItemizedLine {
  label: string;
  amountCents: number;
}

export interface ItemizedResult {
  /** Final amount each person owes: their items plus their share of the adjustments. */
  owed: Map<string, number>;
  /** What each person owes, line by line (items, then each adjustment): sums to `owed`. */
  lines: Map<string, ItemizedLine[]>;
  subtotal: number;
  adjustments: number;
  total: number;
  /** Plain words for each item missing a price, with nobody on it, or not fully assigned. */
  problems: string[];
}

function money(c: number): string {
  return (c / 100).toFixed(2);
}

export function computeItemized(items: readonly ItemInput[], adjs: readonly AdjustmentInput[]): ItemizedResult {
  const byPerson = new Map<string, number>();
  const lines = new Map<string, ItemizedLine[]>();
  const problems: string[] = [];
  const add = (who: string, label: string, cents: number) => {
    if (cents === 0) return;
    const list = lines.get(who) ?? [];
    list.push({ label, amountCents: cents });
    lines.set(who, list);
  };
  let subtotal = 0;
  for (const it of items) {
    const { amounts, gap, total } = itemAmounts(it);
    subtotal += total ?? 0;
    if (total === null) problems.push(`"${it.name}" has no price`);
    else if (it.shares.length === 0) problems.push(`nobody is on "${it.name}"`);
    else if (gap > 0) problems.push(`${money(gap)} of "${it.name}" is not assigned`);
    else if (gap < 0) problems.push(`"${it.name}" is assigned ${money(-gap)} more than it costs`);
    for (const [k, v] of amounts) {
      byPerson.set(k, (byPerson.get(k) ?? 0) + v);
      add(k, it.name, v);
    }
  }
  const owed = new Map(byPerson);
  let adjTotal = 0;
  const labels: string[] = [];
  for (const a of adjs) {
    const amount = adjustmentAmount(a, subtotal);
    if (amount === null) {
      problems.push(`the ${a.kind} line needs either a percent or an amount`);
      continue;
    }
    adjTotal += amount;
    labels.push(a.label?.trim() || a.kind[0]!.toUpperCase() + a.kind.slice(1));
  }
  // As the console does: the lines' sum, spread at once by what each person had.
  if (adjTotal !== 0 && byPerson.size > 0) {
    const sign = adjTotal < 0 ? -1 : 1;
    for (const [k, v] of allocate(Math.abs(adjTotal), [...byPerson.entries()])) {
      owed.set(k, (owed.get(k) ?? 0) + sign * v);
      add(k, labels.join(", "), sign * v);
    }
  }
  return { owed, lines, subtotal, adjustments: adjTotal, total: subtotal + adjTotal, problems };
}
