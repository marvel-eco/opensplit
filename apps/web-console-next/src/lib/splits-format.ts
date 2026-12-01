import type {
  CurrencyAmount,
  SplitExpense,
  SplitExpenseCategory,
  SplitGroupType,
} from "@saas/contracts/splits";

export const CURRENCIES = [
  { code: "USD", symbol: "$", label: "USD ($)" },
  { code: "INR", symbol: "₹", label: "INR (₹)" },
  { code: "EUR", symbol: "€", label: "EUR (€)" },
  { code: "GBP", symbol: "£", label: "GBP (£)" },
  { code: "CAD", symbol: "CA$", label: "CAD (CA$)" },
  { code: "AUD", symbol: "A$", label: "AUD (A$)" },
  { code: "SGD", symbol: "S$", label: "SGD (S$)" },
] as const;

export function formatCents(amountCents: number, currency = "USD"): string {
  const abs = Math.abs(amountCents) / 100;
  try {
    const formatted = new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(abs);
    return amountCents < 0 ? `-${formatted}` : formatted;
  } catch {
    return `${amountCents < 0 ? "-" : ""}${currency} ${abs.toFixed(2)}`;
  }
}

export function formatBalancesList(balances: CurrencyAmount[]): string {
  if (balances.length === 0) return "settled up";
  return balances.map((b) => formatCents(Math.abs(b.amountCents), b.currency)).join(" · ");
}

export const CATEGORY_META: Record<
  SplitExpenseCategory,
  { label: string; emoji: string; bg: string; text: string }
> = {
  food: { label: "Dining", emoji: "🍽️", bg: "bg-amber-500/15", text: "text-amber-600 dark:text-amber-400" },
  groceries: { label: "Groceries", emoji: "🛒", bg: "bg-emerald-500/15", text: "text-emerald-600 dark:text-emerald-400" },
  transport: { label: "Transport", emoji: "🚕", bg: "bg-sky-500/15", text: "text-sky-600 dark:text-sky-400" },
  lodging: { label: "Stay", emoji: "🏨", bg: "bg-indigo-500/15", text: "text-indigo-600 dark:text-indigo-400" },
  utilities: { label: "Bills", emoji: "⚡", bg: "bg-yellow-500/15", text: "text-yellow-600 dark:text-yellow-400" },
  entertainment: { label: "Fun", emoji: "🎬", bg: "bg-pink-500/15", text: "text-pink-600 dark:text-pink-400" },
  general: { label: "General", emoji: "🧾", bg: "bg-slate-500/15", text: "text-slate-600 dark:text-slate-300" },
};

export const GROUP_TYPE_META: Record<
  SplitGroupType,
  { label: string; emoji: string; gradient: string }
> = {
  trip: { label: "Trip", emoji: "✈️", gradient: "from-[#1CC29F] to-teal-600" },
  home: { label: "Home", emoji: "🏠", gradient: "from-emerald-500 to-cyan-600" },
  couple: { label: "Couple", emoji: "💛", gradient: "from-rose-500 to-orange-500" },
  other: { label: "Other", emoji: "✨", gradient: "from-slate-700 to-slate-900" },
  personal: { label: "Personal", emoji: "👤", gradient: "from-emerald-500 to-teal-600" },
};

export function groupExpensesByMonth(
  expenses: SplitExpense[],
): Array<{ monthKey: string; label: string; items: SplitExpense[] }> {
  const buckets = new Map<string, { label: string; items: SplitExpense[] }>();
  for (const exp of expenses) {
    const key = exp.expenseDate.slice(0, 7); // YYYY-MM
    let bucket = buckets.get(key);
    if (!bucket) {
      const [year, month] = key.split("-").map(Number);
      const d = new Date(Date.UTC(year || 2026, (month || 1) - 1, 1));
      const label = d.toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
      bucket = { label, items: [] };
      buckets.set(key, bucket);
    }
    bucket.items.push(exp);
  }
  return [...buckets.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([monthKey, val]) => ({ monthKey, ...val }));
}

export function formatShortDate(isoDate: string): { month: string; day: string } {
  const parts = isoDate.slice(0, 10).split("-").map(Number);
  const d = new Date(Date.UTC(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1));
  return {
    month: d.toLocaleDateString(undefined, { month: "short", timeZone: "UTC" }).toUpperCase(),
    day: String(parts[2] || 1).padStart(2, "0"),
  };
}

/** The app's fallback currency when no default is saved (Account shows INR). */
export const APP_DEFAULT_CURRENCY = "INR";

/** The default currency from Account, else the app default. */
export function resolveDefaultCurrency(stored: string | null | undefined): string {
  const code = stored?.trim().toUpperCase();
  return code && CURRENCIES.some((c) => c.code === code) ? code : APP_DEFAULT_CURRENCY;
}
