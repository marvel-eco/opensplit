/**
 * Itemized splitting (the Spliteco item-card model), as pure functions.
 *
 * An item has people on it, each with a share:
 *  - portion: value ×1000 (½ = 500, 1 = 1000, 2 = 2000)
 *  - pct:     basis points of the item (25% = 2500)
 *  - exact:   cents
 * Exact and percent amounts come off the top; people on portions share what
 * is left in proportion to their portions. Tax / service / discount lines
 * apply to the items subtotal and are spread by what each person had.
 * All money is integer cents; rounding uses largest remainder so every split
 * adds up exactly.
 */

export type ShareMode = "portion" | "pct" | "exact";
export interface ItemShare {
  mode: ShareMode;
  value: number;
}
export interface BillItem {
  key: string;
  name: string;
  qtyText: string;
  /** Price of one, as typed. */
  unitText: string;
  /** Line total, as typed; wins over qty × unit when set. */
  totalText: string;
  shares: Record<string, ItemShare>;
}
export type AdjustmentKind = "tax" | "service" | "discount";
export interface BillAdjustment {
  key: string;
  kind: AdjustmentKind;
  label: string;
  mode: "pct" | "amount";
  valueText: string;
}

export const DEFAULT_SHARE: ItemShare = { mode: "portion", value: 1000 };
export const PORTION_CHIPS = [
  { label: "¼", value: 250 },
  { label: "½", value: 500 },
  { label: "1", value: 1000 },
  { label: "2", value: 2000 },
  { label: "3", value: 3000 },
] as const;
export const PCT_CHIPS = [
  { label: "10%", value: 1000 },
  { label: "25%", value: 2500 },
  { label: "50%", value: 5000 },
  { label: "75%", value: 7500 },
  { label: "100%", value: 10000 },
] as const;

let seq = 0;
export function newKey(prefix: string): string {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}_${seq}`;
}

export function emptyItem(): BillItem {
  return { key: newKey("item"), name: "", qtyText: "1", unitText: "", totalText: "", shares: {} };
}

/** "12.5" → 1250; blank or invalid → null. */
export function parseCents(text: string): number | null {
  const t = text.trim().replace(/,/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

export function itemTotal(item: BillItem): number | null {
  const total = parseCents(item.totalText);
  if (total !== null) return total;
  const unit = parseCents(item.unitText);
  const qty = Number(item.qtyText.trim() || "1");
  if (unit === null || !Number.isFinite(qty) || qty <= 0) return null;
  return Math.round(unit * qty);
}

/** Split `total` across weights so the parts sum exactly (largest remainder). */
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
  const order = [...raw].sort((a, b) => (b.exact - Math.floor(b.exact)) - (a.exact - Math.floor(a.exact)));
  for (let i = 0; i < total - given; i++) {
    const k = order[i % order.length]!.k;
    out.set(k, out.get(k)! + 1);
  }
  return out;
}

/** Each person's part of one item, and what is still unassigned (negative = over). */
export function itemAmounts(item: BillItem): { amounts: Map<string, number>; gap: number; total: number | null } {
  const total = itemTotal(item);
  const amounts = new Map<string, number>();
  if (total === null) return { amounts, gap: 0, total };
  let fixed = 0;
  const portions: Array<[string, number]> = [];
  for (const [who, s] of Object.entries(item.shares)) {
    if (s.mode === "exact") {
      amounts.set(who, s.value);
      fixed += s.value;
    } else if (s.mode === "pct") {
      const v = Math.round((total * s.value) / 10000);
      amounts.set(who, v);
      fixed += v;
    } else portions.push([who, s.value]);
  }
  const rest = total - fixed;
  if (portions.length > 0 && rest > 0) {
    for (const [k, v] of allocate(rest, portions)) amounts.set(k, v);
    return { amounts, gap: 0, total };
  }
  portions.forEach(([k]) => amounts.set(k, 0));
  return { amounts, gap: rest, total };
}

export function itemsSubtotal(items: readonly BillItem[]): number {
  return items.reduce((a, it) => a + (itemTotal(it) ?? 0), 0);
}

/** Signed cents of one adjustment line against the subtotal (discount is negative). */
export function adjustmentAmount(a: BillAdjustment, subtotal: number): number | null {
  const n = Number(a.valueText.trim() || "NaN");
  if (!Number.isFinite(n) || n < 0) return null;
  const cents = a.mode === "pct" ? Math.round((subtotal * n) / 100) : Math.round(n * 100);
  return a.kind === "discount" ? -cents : cents;
}

export function adjustmentsTotal(adjs: readonly BillAdjustment[], subtotal: number): number {
  return adjs.reduce((s, a) => s + (adjustmentAmount(a, subtotal) ?? 0), 0);
}

export interface ItemizedResult {
  /** Final amount each person owes, items + their share of adjustments. */
  owed: Map<string, number>;
  subtotal: number;
  adjustments: number;
  total: number;
  /** Items missing a price, nobody on them, or not fully assigned. */
  problems: number;
}

export function computeItemized(items: readonly BillItem[], adjs: readonly BillAdjustment[]): ItemizedResult {
  const byPerson = new Map<string, number>();
  let problems = 0;
  for (const it of items) {
    const { amounts, gap, total } = itemAmounts(it);
    if (total === null || Object.keys(it.shares).length === 0 || gap !== 0) problems++;
    for (const [k, v] of amounts) byPerson.set(k, (byPerson.get(k) ?? 0) + v);
  }
  const subtotal = itemsSubtotal(items);
  const adj = adjustmentsTotal(adjs, subtotal);
  const owed = new Map(byPerson);
  if (adj !== 0 && byPerson.size > 0) {
    const sign = adj < 0 ? -1 : 1;
    for (const [k, v] of allocate(Math.abs(adj), [...byPerson.entries()])) owed.set(k, (owed.get(k) ?? 0) + sign * v);
  }
  return { owed, subtotal, adjustments: adj, total: subtotal + adj, problems };
}

/** The badge on a face when it is not one portion: ¼ ½ ×2 25% ₹. */
export function faceBadge(s: ItemShare | undefined): string {
  if (!s) return "";
  if (s.mode === "exact") return "₹";
  if (s.mode === "pct") return `${Math.round(s.value) / 100}%`;
  if (s.value === 1000) return "";
  const chip = PORTION_CHIPS.find((c) => c.value === s.value);
  if (chip && s.value < 1000) return chip.label;
  return `×${Math.round(s.value / 10) / 100}`;
}

/** Switching a person's measure: portions back to 1; % and ₹ start from what they pay now. */
export function switchMode(mode: ShareMode, current: number, total: number): ItemShare {
  if (mode === "portion") return { mode, value: 1000 };
  if (mode === "pct") {
    const bp = total > 0 ? Math.round((current * 10000) / total / 100) * 100 : 0;
    return { mode, value: Math.min(10000, Math.max(100, bp)) };
  }
  return { mode, value: Math.max(0, Math.min(total, current)) };
}

/** The line under an item card. */
export function itemStatus(item: BillItem, fmt: (c: number) => string): { text: string; bad: boolean } {
  const { gap, total } = itemAmounts(item);
  const on = Object.keys(item.shares).length;
  if (total === null) return { text: "Add the price", bad: true };
  if (on === 0) return { text: "Tap + to add who had this", bad: true };
  if (gap > 0) return { text: `${fmt(gap)} still not assigned`, bad: true };
  if (gap < 0) return { text: `${fmt(-gap)} more than the item costs`, bad: true };
  return { text: `Shared by ${on}`, bad: false };
}
