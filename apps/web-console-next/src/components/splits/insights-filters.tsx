"use client";

import * as React from "react";
import { ArrowLeft, Check, ChevronRight, Search } from "lucide-react";
import type { SplitExpenseCategory, SplitInsightsBasis } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import { formatCents } from "@/lib/splits-format";
import { Segmented } from "./charts/area-chart";
import { CategoryTile, PatternAvatar, SwitchKnob } from "./kit";
import { SwModal } from "./sw-ui";

/** What Insights is narrowed to (IV-2). The range and the currency are kept apart: Clear leaves them alone. */
export interface InsightsFilters {
  groupId: string | null;
  personId: string | null;
  category: SplitExpenseCategory | null;
  basis: SplitInsightsBasis;
}
export const NO_FILTERS: InsightsFilters = { groupId: null, personId: null, category: null, basis: "share" };

/** Something to choose, and what was spent on it in the range. */
export interface FilterOption {
  id: string;
  name: string;
  cents: number;
}
type ListKind = "group" | "person" | "category";
const TITLES: Record<ListKind, string> = { group: "Group", person: "Person", category: "Category" };
const SEARCH_FROM = 8;

/** Most spent first, then A to Z. */
const inOrder = (l: FilterOption[]) => [...l].sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));

/**
 * Insights' filters, in one sheet: Group, Person and Category each open their
 * own list inside it, and the page behind follows every change.
 */
export function InsightsFilterSheet({
  open,
  onClose,
  filters,
  onChange,
  groups,
  people,
  categories,
  currencies,
  currency,
  onCurrency,
  personal,
  shows,
}: {
  open: boolean;
  onClose: () => void;
  filters: InsightsFilters;
  onChange: (next: InsightsFilters) => void;
  groups: FilterOption[];
  people: FilterOption[];
  categories: FilterOption[];
  currencies: string[];
  currency: string;
  onCurrency: (c: string) => void;
  /** The "Include Personal" switch; null when there is nothing Personal. */
  personal: { on: boolean; set: (v: boolean) => void } | null;
  /** What the page shows with these filters. */
  shows: { count: number; cents: number } | null;
}) {
  const [list, setList] = React.useState<ListKind | null>(null);
  const [find, setFind] = React.useState("");
  React.useEffect(() => {
    setList(null);
    setFind("");
  }, [open]);

  const options: Record<ListKind, FilterOption[]> = { group: groups, person: people, category: categories };
  const chosen: Record<ListKind, string | null> = { group: filters.groupId, person: filters.personId, category: filters.category };
  const nameOf = (k: ListKind) => (chosen[k] ? (options[k].find((o) => o.id === chosen[k])?.name ?? "1 chosen") : null);
  const choose = (k: ListKind, id: string | null) => {
    onChange({
      ...filters,
      ...(k === "group" ? { groupId: id } : k === "person" ? { personId: id } : { category: id as SplitExpenseCategory | null }),
    });
    setList(null);
    setFind("");
  };
  const any = !!filters.groupId || !!filters.personId || !!filters.category || filters.basis !== "share";

  return (
    <SwModal open={open} onClose={onClose} title={list ? TITLES[list] : "Filters"}>
      {list ? (
        <div className="px-5">
          <button
            type="button"
            onClick={() => {
              setList(null);
              setFind("");
            }}
            className="-ml-2 flex h-11 items-center gap-1.5 px-2 text-[15px] font-bold"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden /> All filters
          </button>
          {options[list].length > SEARCH_FROM && (
            <label className="mb-2 flex h-11 items-center gap-2 rounded-full bg-[var(--sw-bg-2)] px-3.5">
              <Search className="h-[18px] w-[18px] shrink-0 text-[var(--sw-muted)]" aria-hidden />
              <input
                value={find}
                onChange={(e) => setFind(e.target.value)}
                placeholder={`Find a ${TITLES[list].toLowerCase()}`}
                aria-label={`Find a ${TITLES[list].toLowerCase()}`}
                className="min-w-0 flex-1 border-0 bg-transparent text-[16px] outline-none placeholder:text-[var(--sw-muted)]"
              />
            </label>
          )}
          <ul className="-mx-5">
            {!find && (
              <Option
                name={list === "person" ? "Everyone" : list === "group" ? "All groups" : "All categories"}
                on={!chosen[list]}
                onClick={() => choose(list, null)}
              />
            )}
            {inOrder(options[list])
              .filter((o) => o.name.toLowerCase().includes(find.trim().toLowerCase()))
              .map((o) => (
                <Option
                  key={o.id}
                  icon={
                    list === "person" ? (
                      <PatternAvatar seed={o.id} name={o.name} size={32} />
                    ) : list === "category" ? (
                      <CategoryTile category={o.id as SplitExpenseCategory} size={32} />
                    ) : null
                  }
                  name={o.name}
                  amount={o.cents > 0 ? formatCents(o.cents, currency) : ""}
                  on={chosen[list] === o.id}
                  onClick={() => choose(list, o.id)}
                />
              ))}
          </ul>
        </div>
      ) : (
        <div className="px-5">
          {(["group", "person", "category"] as const).map((k) => (
            <button key={k} type="button" onClick={() => setList(k)} className="flex min-h-[52px] w-full items-center gap-3 border-b border-[var(--sw-line)] text-left text-[17px]">
              <span className="flex-1">{TITLES[k]}</span>
              <span className={cn("min-w-0 max-w-[60%] truncate", nameOf(k) ? "font-bold" : "text-[var(--sw-muted)]")}>{nameOf(k) ?? (k === "person" ? "Everyone" : "All")}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--sw-muted)]" aria-hidden />
            </button>
          ))}
          <div className="flex min-h-[60px] flex-wrap items-center justify-between gap-2 border-b border-[var(--sw-line)] py-2 text-[17px]">
            <span id="insights-count">Count</span>
            <Segmented
              id="insights-basis"
              options={[["share", "My share"], ["total", "Whole bills"]] as const}
              value={filters.basis}
              onChange={(basis) => onChange({ ...filters, basis })}
            />
          </div>
          {currencies.length > 1 && (
            <label className="flex min-h-[52px] items-center gap-3 border-b border-[var(--sw-line)] text-[17px]">
              <span className="flex-1">Currency</span>
              <select
                value={currency}
                onChange={(e) => onCurrency(e.target.value)}
                className="h-11 rounded-full border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-3 text-[16px] font-bold text-[var(--sw-fg)]"
              >
                {currencies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          )}
          {personal && (
            <button
              type="button"
              role="switch"
              aria-checked={personal.on || !!filters.groupId}
              disabled={!!filters.groupId}
              onClick={() => personal.set(!personal.on)}
              className="flex min-h-[52px] w-full items-center gap-3 border-b border-[var(--sw-line)] text-left text-[17px] disabled:opacity-60"
            >
              <span className="flex-1">
                Include Personal
                {filters.groupId && <span className="block text-[13px] text-[var(--sw-muted)]">One group is chosen</span>}
              </span>
              <SwitchKnob on={personal.on} disabled={!!filters.groupId} />
            </button>
          )}
          <div className="flex items-center gap-2 pt-4">
            {any && (
              <button type="button" onClick={() => onChange(NO_FILTERS)} className="h-12 shrink-0 px-3 text-[15px] font-bold underline">
                Clear filters
              </button>
            )}
            <button type="button" onClick={onClose} className="h-12 min-w-0 flex-1 truncate rounded-full bg-[var(--sw-main)] px-4 text-[15px] font-bold text-[var(--sw-on-main)]">
              {shows ? (shows.count === 0 ? "No expenses match" : `Show ${shows.count} expense${shows.count === 1 ? "" : "s"}, ${formatCents(shows.cents, currency)}`) : "Show"}
            </button>
          </div>
        </div>
      )}
    </SwModal>
  );
}

function Option({ icon = null, name, amount = "", on, onClick }: { icon?: React.ReactNode; name: string; amount?: string; on: boolean; onClick: () => void }) {
  return (
    <li>
      <button type="button" aria-pressed={on} onClick={onClick} className={cn("flex min-h-[52px] w-full items-center gap-3 px-5 text-left text-[17px]", on && "bg-[var(--sw-bg-2)]")}>
        {icon}
        <span className={cn("min-w-0 flex-1 truncate", on && "font-bold")}>{name}</span>
        <span className="shrink-0 text-[15px] tabular-nums text-[var(--sw-fg-2)]">{amount}</span>
        <Check className={cn("h-4 w-4 shrink-0", !on && "invisible")} aria-hidden />
      </button>
    </li>
  );
}
