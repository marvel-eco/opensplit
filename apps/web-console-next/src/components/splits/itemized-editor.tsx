"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { formatCents } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import {
  DEFAULT_SHARE,
  PCT_CHIPS,
  PORTION_CHIPS,
  adjustmentAmount,
  computeItemized,
  emptyItem,
  faceBadge,
  itemAmounts,
  itemStatus,
  itemTotal,
  itemsSubtotal,
  newKey,
  switchMode,
  type AdjustmentKind,
  type BillAdjustment,
  type BillItem,
  type ItemShare,
  type ShareMode,
} from "@/lib/itemized";
import { PatternAvatar, ROUND_BTN } from "./kit";

export interface ItemPerson {
  userId: string;
  name: string;
  color: string;
}

type Open =
  | { kind: "who" }
  | { kind: "face"; who: string }
  | { kind: "item" }
  | { kind: "adjustments" }
  | null;

/**
 * Itemized split (Spliteco item cards): one card per item, swiped between with
 * dots above; the people on it as face tiles with their amount and a badge;
 * + adds people; tapping a face sets how much they had (portions, %, ₹).
 * Tax, service and discount are spread by what each person had.
 */
export function ItemizedEditor({
  people,
  currency,
  items,
  setItems,
  adjustments,
  setAdjustments,
}: {
  people: ItemPerson[];
  currency: string;
  items: BillItem[];
  setItems: React.Dispatch<React.SetStateAction<BillItem[]>>;
  adjustments: BillAdjustment[];
  setAdjustments: React.Dispatch<React.SetStateAction<BillAdjustment[]>>;
}) {
  const [current, setCurrent] = React.useState(0);
  const [open, setOpen] = React.useState<Open>(null);
  // New items start as an entry card (name + price) and flip into the full card.
  const [drafts, setDrafts] = React.useState<Set<string>>(
    () => new Set(items.filter((it) => !it.name.trim() || itemTotal(it) === null).map((it) => it.key)),
  );
  const finishDraft = (key: string, index: number) => {
    setDrafts((d) => {
      const n = new Set(d);
      n.delete(key);
      return n;
    });
    setCurrent(index);
    setTimeout(() => setOpen({ kind: "who" }), 220);
  };
  const track = React.useRef<HTMLDivElement>(null);
  const fmt = (c: number) => formatCents(c, currency);
  const cur = Math.min(current, Math.max(0, items.length - 1));
  const item = items[cur];
  const result = computeItemized(items, adjustments);
  const nameOf = (id: string) => people.find((p) => p.userId === id)?.name ?? "Someone";
  const colorOf = (id: string) => people.find((p) => p.userId === id)?.color ?? "#5b5f97";

  const go = (i: number) => {
    setCurrent(i);
    const el = track.current?.children[i] as HTMLElement | undefined;
    el?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  };
  const update = (key: string, fn: (it: BillItem) => BillItem) =>
    setItems((list) => list.map((it) => (it.key === key ? fn(it) : it)));
  const setShare = (key: string, who: string, share: ItemShare | null) =>
    update(key, (it) => {
      const shares = { ...it.shares };
      if (share) shares[who] = share;
      else delete shares[who];
      return { ...it, shares };
    });
  const addItem = () => {
    const it = emptyItem();
    setDrafts((d) => new Set(d).add(it.key));
    setItems((list) => [...list, it]);
    setCurrent(items.length);
    setTimeout(() => go(items.length), 50);
  };

  // Keep the dots in step with swiping.
  const onScroll = () => {
    const el = track.current;
    if (!el) return;
    const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
    if (i !== current) setCurrent(i);
  };

  React.useEffect(() => {
    if (items.length === 0) {
      const it = emptyItem();
      setDrafts((d) => new Set(d).add(it.key));
      setItems([it]);
    }
  }, [items.length, setItems]);

  return (
    <div
      className="flex min-h-full flex-col"
      onKeyDown={(e) => {
        // The editor lives inside the expense form: Enter in an item field must not save the expense.
        if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault();
      }}
    >
      {items.length > 1 && (
        <div role="tablist" aria-label="Items" className="flex justify-center gap-1.5 pt-4">
          {items.map((it, i) => {
            const bad = itemStatus(it, fmt).bad;
            return (
              <button
                key={it.key}
                type="button"
                role="tab"
                aria-selected={i === cur}
                aria-label={`${it.name || `Item ${i + 1}`}${bad ? ", not fully assigned" : ""}`}
                onClick={() => go(i)}
                className={cn(
                  "h-2 rounded-full transition-all",
                  i === cur ? "w-6 bg-[var(--sw-mark)]" : bad ? "w-2 bg-[var(--sw-neg)]" : "w-2 bg-[var(--sw-line-strong)]",
                )}
              />
            );
          })}
        </div>
      )}

      {/* Cards, swiped between */}
      <div
        ref={track}
        onScroll={onScroll}
        className="flex snap-x snap-mandatory overflow-x-auto pt-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {items.map((it, index) => {
          const total = itemTotal(it);
          const status = itemStatus(it, fmt);
          const { amounts } = itemAmounts(it);
          const label = it.name || `Item ${index + 1}`;
          const qty = Number(it.qtyText || "1");
          return (
            <div key={it.key} className="w-full shrink-0 snap-center px-4 [perspective:1200px]">
              <AnimatePresence mode="wait" initial={false}>
              {drafts.has(it.key) ? (
                <EntryCard
                  key="entry"
                  index={index}
                  item={it}
                  currency={currency}
                  onChange={(patch) => update(it.key, (x) => ({ ...x, ...patch }))}
                  onDone={() => finishDraft(it.key, index)}
                  onCancel={
                    items.length > 1
                      ? () => {
                          setItems((list) => list.filter((x) => x.key !== it.key));
                          setCurrent(Math.max(0, index - 1));
                        }
                      : null
                  }
                />
              ) : (
              <motion.article
                key="card"
                initial={{ rotateY: -90, opacity: 0 }}
                animate={{ rotateY: 0, opacity: 1 }}
                exit={{ rotateY: 90, opacity: 0 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
                aria-label={label}
                className={cn(
                  "flex min-h-[300px] flex-col gap-4 rounded-[26px] bg-[var(--sw-bg-2)] p-5",
                  status.bad && "shadow-[inset_0_0_0_1px_var(--sw-neg)]",
                )}
              >
                <div className="flex items-start gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCurrent(index);
                      setOpen({ kind: "item" });
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block text-[15px] text-[var(--sw-muted)]">
                      {qty > 1 && it.unitText ? `${qty} × ${it.unitText}` : "Tap to name and price"}
                    </span>
                    <span className="flex items-baseline justify-between gap-2.5 text-[17px] font-bold">
                      <span className="truncate">{label}</span>
                      <span className="shrink-0 font-bold">{total === null ? "—" : fmt(total)}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Change ${label}`}
                    onClick={() => {
                      setCurrent(index);
                      setOpen({ kind: "item" });
                    }}
                    className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full bg-[var(--sw-bg-3)]"
                  >
                    <MoreHorizontal className="h-5 w-5" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  {people
                    .filter((p) => it.shares[p.userId])
                    .map((p) => {
                      const badge = faceBadge(it.shares[p.userId]);
                      return (
                        <button
                          key={p.userId}
                          type="button"
                          aria-label={`${p.name} ${fmt(amounts.get(p.userId) ?? 0)}${badge ? ` (${badge})` : ""}, tap to adjust`}
                          onClick={() => {
                            setCurrent(index);
                            setOpen({ kind: "face", who: p.userId });
                          }}
                          className="relative flex h-[92px] flex-col items-center justify-center gap-1 rounded-[20px]"
                          style={{ background: `${p.color}33` }}
                        >
                          <PatternAvatar seed={p.userId} color={p.color} size={38} />
                          <span className="text-[15px] font-medium tabular-nums">{fmt(amounts.get(p.userId) ?? 0)}</span>
                          {badge && (
                            <span className="absolute right-2 top-2 flex h-5 items-center rounded-full bg-[var(--sw-main)] px-1.5 text-[13px] font-bold text-[var(--sw-on-main)]">
                              {badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  <button
                    type="button"
                    aria-label={`Who had ${label}? Add people`}
                    onClick={() => {
                      setCurrent(index);
                      setOpen({ kind: "who" });
                    }}
                    className="flex h-[92px] items-center justify-center rounded-[20px] border-[1.5px] border-dashed border-[var(--sw-line-strong)] text-[28px] text-[var(--sw-link)]"
                  >
                    +
                  </button>
                </div>
                <span className={cn("mt-auto text-[15px]", status.bad ? "text-[var(--sw-neg)]" : "text-[var(--sw-muted)]")}>
                  {status.text}
                </span>
              </motion.article>
              )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap justify-center gap-2 px-4 pt-4">
        <button type="button" onClick={addItem} className="inline-flex h-10 items-center gap-1 rounded-full bg-[var(--sw-bg-3)] px-4 text-[15px] font-bold">
          <Plus className="h-4 w-4" /> Item
        </button>
        <button
          type="button"
          onClick={() => setOpen({ kind: "adjustments" })}
          className="inline-flex h-10 items-center rounded-full bg-[var(--sw-bg-3)] px-4 text-[15px] font-bold"
        >
          Tax, service &amp; discount
          {result.adjustments !== 0 ? ` · ${result.adjustments > 0 ? "+" : "−"}${fmt(Math.abs(result.adjustments))}` : ""}
        </button>
      </div>

      {/* Each person's total */}
      <div className="sticky bottom-0 mt-auto bg-[linear-gradient(transparent,var(--sw-bg)_18%)] px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3">
        <div className="flex gap-1.5 overflow-x-auto rounded-[22px] bg-[var(--sw-bg-2)] px-3.5 py-3 [scrollbar-width:none]" aria-label="Each person's total">
          {[...result.owed.entries()].filter(([, v]) => v !== 0).length === 0 ? (
            <span className="text-[15px] text-[var(--sw-muted)]">Tap + on an item to say who had it</span>
          ) : (
            people
              .filter((p) => (result.owed.get(p.userId) ?? 0) !== 0)
              .map((p) => (
                <div key={p.userId} className="flex w-[64px] shrink-0 flex-col items-center gap-1 text-[13px] font-medium">
                  <PatternAvatar seed={p.userId} color={p.color} size={30} />
                  <span className="max-w-full truncate">{p.name}</span>
                  <span className="tabular-nums">{fmt(result.owed.get(p.userId) ?? 0)}</span>
                </div>
              ))
          )}
        </div>
        <p className="mt-2 text-center text-[15px] text-[var(--sw-muted)]">
          Bill {fmt(result.total)}
          {result.problems > 0 && (
            <span className="text-[var(--sw-neg)]">
              {" "}
              · {result.problems} item{result.problems === 1 ? "" : "s"} to finish
            </span>
          )}
        </p>
      </div>

      {/* ── Sheets ───────────────────────────────────────────────── */}
      <Sheet open={open?.kind === "who" && !!item} onClose={() => setOpen(null)} label="Who had it?">
        {item && (
          <>
            <div className="flex items-center justify-between">
              <h3 className="text-[20px] font-bold">Who had it?</h3>
              <button
                type="button"
                onClick={() =>
                  update(item.key, (it) => {
                    const shares = { ...it.shares };
                    for (const p of people) shares[p.userId] ??= { ...DEFAULT_SHARE };
                    return { ...it, shares };
                  })
                }
                className="rounded-full bg-[var(--sw-bg-3)] px-4 py-2 text-[15px] font-bold"
              >
                Everyone
              </button>
            </div>
            {cur > 0 && (
              <button
                type="button"
                onClick={() => {
                  const prev = items[cur - 1]!;
                  update(item.key, (it) => ({ ...it, shares: Object.fromEntries(Object.entries(prev.shares).map(([k, v]) => [k, { ...v }])) }));
                }}
                className="self-start rounded-full bg-[var(--sw-bg-3)] px-4 py-2 text-[15px] font-bold"
              >
                Same as last item
              </button>
            )}
            <div className="grid max-h-[46dvh] grid-cols-4 gap-2 overflow-y-auto">
              {people.map((p) => {
                const on = !!item.shares[p.userId];
                return (
                  <button
                    key={p.userId}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setShare(item.key, p.userId, on ? null : { ...DEFAULT_SHARE })}
                    className={cn(
                      "flex h-[84px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-[18px] px-1 text-[13px] font-medium",
                      on ? "shadow-[0_0_0_2px_var(--sw-accent)]" : "bg-[var(--sw-bg-3)]",
                    )}
                    style={on ? { background: `${p.color}33` } : undefined}
                  >
                    <PatternAvatar seed={p.userId} color={p.color} size={34} />
                    <span className="max-w-full truncate">{p.name}</span>
                  </button>
                );
              })}
            </div>
            <DoneButton onClick={() => setOpen(null)} />
          </>
        )}
      </Sheet>

      <Sheet open={open?.kind === "face" && !!item?.shares[open.who]} onClose={() => setOpen(null)} label="How much they had">
        {open?.kind === "face" && item && item.shares[open.who] && (
          <FacePanel
            share={item.shares[open.who]!}
            name={nameOf(open.who)}
            color={colorOf(open.who)}
            who={open.who}
            current={itemAmounts(item).amounts.get(open.who) ?? 0}
            total={itemTotal(item) ?? 0}
            fmt={fmt}
            onChange={(s) => setShare(item.key, open.who, s)}
            onRemove={() => {
              setShare(item.key, open.who, null);
              setOpen(null);
            }}
            onDone={() => setOpen(null)}
          />
        )}
      </Sheet>

      <Sheet open={open?.kind === "item" && !!item} onClose={() => setOpen(null)} label="Item">
        {item && (
          <>
            <h3 className="text-[20px] font-bold">
              Item {cur + 1} of {items.length}
            </h3>
            <input
              autoFocus={!item.name}
              placeholder="Item name"
              aria-label="Item name"
              maxLength={120}
              value={item.name}
              onChange={(e) => update(item.key, (it) => ({ ...it, name: e.target.value }))}
              className="h-12 rounded-[12px] border border-[var(--sw-line)] bg-[var(--sw-bg-3)] px-3 text-[17px] focus:border-[var(--sw-accent)]"
            />
            <div className="grid grid-cols-[70px_minmax(0,1fr)_minmax(0,1fr)] gap-2">
              {(
                [
                  ["Qty", "qtyText", "1"],
                  ["Each", "unitText", "—"],
                  ["Total", "totalText", itemTotal(item) !== null && !item.totalText ? String((itemTotal(item) ?? 0) / 100) : "total"],
                ] as const
              ).map(([label, field, ph]) => (
                <label key={field} className="flex flex-col gap-1 text-[13px] text-[var(--sw-muted)]">
                  {label}
                  <input
                    inputMode="decimal"
                    placeholder={ph}
                    value={item[field]}
                    onChange={(e) => update(item.key, (it) => ({ ...it, [field]: e.target.value }))}
                    className="h-11 min-w-0 rounded-[12px] border border-[var(--sw-line)] bg-[var(--sw-bg-3)] px-2.5 text-[17px] text-[var(--sw-fg)] focus:border-[var(--sw-accent)]"
                  />
                </label>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <SheetAction
                onClick={() =>
                  update(item.key, (it) => ({ ...it, shares: Object.fromEntries(people.map((p) => [p.userId, { ...DEFAULT_SHARE }])) }))
                }
              >
                Everyone
              </SheetAction>
              <SheetAction
                onClick={() =>
                  update(item.key, (it) => ({ ...it, shares: Object.fromEntries(Object.keys(it.shares).map((k) => [k, { ...DEFAULT_SHARE }])) }))
                }
              >
                Split evenly
              </SheetAction>
              <SheetAction onClick={() => update(item.key, (it) => ({ ...it, shares: {} }))}>Reset</SheetAction>
              <SheetAction
                danger
                onClick={() => {
                  setItems((list) => list.filter((it) => it.key !== item.key));
                  setCurrent(Math.max(0, cur - 1));
                  setOpen(null);
                }}
              >
                Remove item
              </SheetAction>
            </div>
            <DoneButton onClick={() => setOpen(null)} />
          </>
        )}
      </Sheet>

      <Sheet open={open?.kind === "adjustments"} onClose={() => setOpen(null)} label="Tax, service and discount">
        <Adjustments adjustments={adjustments} setAdjustments={setAdjustments} subtotal={itemsSubtotal(items)} fmt={fmt} />
        <DoneButton onClick={() => setOpen(null)} />
      </Sheet>
    </div>
  );
}

function FacePanel({
  share,
  name,
  color,
  who,
  current,
  total,
  fmt,
  onChange,
  onRemove,
  onDone,
}: {
  share: ItemShare;
  name: string;
  color: string;
  who: string;
  current: number;
  total: number;
  fmt: (c: number) => string;
  onChange: (s: ItemShare) => void;
  onRemove: () => void;
  onDone: () => void;
}) {
  const chips = share.mode === "portion" ? PORTION_CHIPS : share.mode === "pct" ? PCT_CHIPS : [];
  return (
    <>
      <div className="flex items-center gap-3">
        <PatternAvatar seed={who} color={color} size={40} />
        <span className="flex-1 text-[17px] font-bold">{name}</span>
        <span className="text-[17px] font-bold tabular-nums">{fmt(current)}</span>
      </div>
      <div role="tablist" aria-label="Measure by" className="grid grid-cols-3 gap-1 rounded-[12px] bg-[var(--sw-bg-3)] p-1">
        {(["portion", "pct", "exact"] as ShareMode[]).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={share.mode === m}
            onClick={() => share.mode !== m && onChange(switchMode(m, current, total))}
            className={cn("h-10 rounded-[10px] text-[17px] font-bold", share.mode === m ? "bg-[var(--sw-bg)] shadow" : "text-[var(--sw-muted)]")}
          >
            {m === "portion" ? "Portions" : m === "pct" ? "%" : "Amount"}
          </button>
        ))}
      </div>
      {chips.length > 0 ? (
        <div className="grid grid-cols-5 gap-1.5">
          {chips.map((c) => (
            <button
              key={c.label}
              type="button"
              aria-pressed={share.value === c.value}
              onClick={() => onChange({ mode: share.mode, value: c.value })}
              className={cn(
                "h-11 rounded-[12px] text-[17px] font-medium",
                share.value === c.value ? "bg-[var(--sw-main)] text-[var(--sw-on-main)]" : "bg-[var(--sw-bg-3)]",
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label="Less"
            onClick={() => onChange({ mode: "exact", value: Math.max(0, share.value - 1000) })}
            className="h-12 w-14 rounded-[14px] bg-[var(--sw-bg-3)] text-[20px]"
          >
            −
          </button>
          <input
            inputMode="decimal"
            aria-label="Amount they had"
            value={(share.value / 100).toFixed(2)}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n) && n >= 0) onChange({ mode: "exact", value: Math.min(total, Math.round(n * 100)) });
            }}
            className="h-12 min-w-0 flex-1 rounded-[14px] bg-transparent text-center text-[20px] font-bold tabular-nums"
          />
          <button
            type="button"
            aria-label="More"
            onClick={() => onChange({ mode: "exact", value: Math.min(total, share.value + 1000) })}
            className="h-12 w-14 rounded-[14px] bg-[var(--sw-bg-3)] text-[20px]"
          >
            +
          </button>
        </div>
      )}
      <p className="text-[13px] text-[var(--sw-muted)]">
        {share.mode === "portion"
          ? "People on portions share whatever is left after any % or amounts."
          : share.mode === "pct"
            ? "Their percentage comes off the top; everyone on portions shares the rest."
            : "A fixed amount for them; everyone on portions shares the rest."}
      </p>
      <button type="button" onClick={onRemove} className="h-11 rounded-[12px] text-[17px] font-bold text-[var(--sw-err-fg)]">
        Remove from item
      </button>
      <DoneButton onClick={onDone} />
    </>
  );
}

const ADJ_KINDS: Array<{ kind: AdjustmentKind; label: string }> = [
  { kind: "tax", label: "Tax" },
  { kind: "service", label: "Service" },
  { kind: "discount", label: "Discount" },
];

function Adjustments({
  adjustments,
  setAdjustments,
  subtotal,
  fmt,
}: {
  adjustments: BillAdjustment[];
  setAdjustments: React.Dispatch<React.SetStateAction<BillAdjustment[]>>;
  subtotal: number;
  fmt: (c: number) => string;
}) {
  const update = (key: string, fn: (a: BillAdjustment) => BillAdjustment) =>
    setAdjustments((list) => list.map((a) => (a.key === key ? fn(a) : a)));
  const net = adjustments.reduce((s, a) => s + (adjustmentAmount(a, subtotal) ?? 0), 0);
  return (
    <section aria-label="Tax and discount" className="flex flex-col gap-3">
      <h3 className="text-[20px] font-bold">Tax, service &amp; discount</h3>
      {adjustments.length === 0 && <span className="text-[15px] text-[var(--sw-muted)]">None yet.</span>}
      {adjustments.map((a) => {
        const amount = adjustmentAmount(a, subtotal);
        return (
          <div key={a.key} className="flex flex-col gap-2 border-b border-[var(--sw-line)] pb-3">
            <div className="flex items-center justify-between gap-2">
              <input
                aria-label="What the bill calls it"
                placeholder={a.kind === "tax" ? "GST" : a.kind === "service" ? "Service charge" : "Discount"}
                value={a.label}
                maxLength={60}
                onChange={(e) => update(a.key, (x) => ({ ...x, label: e.target.value }))}
                className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--sw-fg-2)]"
              />
              <span className={cn("text-[15px] tabular-nums", a.kind === "discount" && "text-[var(--sw-pos)]")}>
                {amount === null ? "—" : `${amount < 0 ? "−" : ""}${fmt(Math.abs(amount))}`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div role="radiogroup" aria-label="Percent or amount" className="grid w-[110px] grid-cols-2 gap-1 rounded-[10px] bg-[var(--sw-bg-3)] p-1">
                {(["pct", "amount"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={a.mode === m}
                    onClick={() => update(a.key, (x) => ({ ...x, mode: m }))}
                    className={cn("h-9 rounded-[8px] text-[17px] font-bold", a.mode === m ? "bg-[var(--sw-bg)] shadow" : "text-[var(--sw-muted)]")}
                  >
                    {m === "pct" ? "%" : "Amt"}
                  </button>
                ))}
              </div>
              <input
                inputMode="decimal"
                aria-label={a.mode === "pct" ? "Percentage of the subtotal" : "Amount"}
                value={a.valueText}
                onChange={(e) => update(a.key, (x) => ({ ...x, valueText: e.target.value }))}
                className="h-11 min-w-0 flex-1 rounded-[10px] border border-[var(--sw-line)] bg-[var(--sw-bg-3)] px-3 text-[17px] focus:border-[var(--sw-accent)]"
              />
              <button
                type="button"
                aria-label="Remove this line"
                onClick={() => setAdjustments((list) => list.filter((x) => x.key !== a.key))}
                className="flex h-11 w-11 items-center justify-center rounded-[10px] text-[var(--sw-err-fg)]"
              >
                <Trash2 className="h-5 w-5" />
              </button>
            </div>
          </div>
        );
      })}
      <div className="flex gap-2">
        {ADJ_KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            onClick={() =>
              setAdjustments((list) => [
                ...list,
                {
                  key: newKey("adj"),
                  kind: k.kind,
                  label: "",
                  mode: k.kind === "discount" ? "amount" : "pct",
                  valueText: k.kind === "tax" ? "5" : k.kind === "service" ? "10" : "",
                },
              ])
            }
            className="h-11 rounded-full bg-[var(--sw-bg-3)] px-4 text-[15px] font-bold"
          >
            + {k.label}
          </button>
        ))}
      </div>
      <span className="text-[13px] text-[var(--sw-muted)]">
        {net !== 0 ? `${net > 0 ? "Adds" : "Takes off"} ${fmt(Math.abs(net))}. ` : ""}Spread by what each person had.
      </span>
    </section>
  );
}

function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: React.ReactNode }) {
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center" role="dialog" aria-label={label}>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.5 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black"
          />
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
            className="relative flex max-h-[88dvh] w-full max-w-[460px] flex-col gap-3.5 overflow-y-auto rounded-t-[24px] bg-[var(--sw-bg)] p-5 pb-[max(20px,env(safe-area-inset-bottom))] text-[var(--sw-fg)]"
          >
            <span className="mx-auto h-1.5 w-10 shrink-0 rounded-full bg-[var(--sw-line-strong)]" aria-hidden />
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

function SheetAction({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("h-12 rounded-[12px] bg-[var(--sw-bg-3)] text-[17px] font-bold", danger && "text-[var(--sw-err-fg)]")}
    >
      {children}
    </button>
  );
}

function DoneButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="h-12 rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)]">
      Done
    </button>
  );
}

/** First step for a new item: name and price on the card itself; Continue flips it into the full card. */
function EntryCard({
  index,
  item,
  currency,
  onChange,
  onDone,
  onCancel,
}: {
  index: number;
  item: BillItem;
  currency: string;
  onChange: (patch: Partial<BillItem>) => void;
  onDone: () => void;
  onCancel: (() => void) | null;
}) {
  const total = itemTotal(item);
  const ready = item.name.trim().length > 0 && total !== null && total > 0;
  const symbol = (() => {
    try {
      return (
        new Intl.NumberFormat(undefined, { style: "currency", currency, currencyDisplay: "narrowSymbol" })
          .formatToParts(0)
          .find((p) => p.type === "currency")?.value ?? currency
      );
    } catch {
      return currency;
    }
  })();
  return (
    <motion.div
      role="group"
      initial={{ rotateY: 90, opacity: 0 }}
      animate={{ rotateY: 0, opacity: 1 }}
      exit={{ rotateY: -90, opacity: 0 }}
      transition={{ duration: 0.18, ease: "easeIn" }}
      // Not a <form>: it sits inside the expense form, and nested forms would submit the expense.
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (ready) onDone();
        }
      }}
      aria-label={`New item ${index + 1}`}
      className="flex min-h-[300px] flex-col gap-5 rounded-[26px] bg-[var(--sw-bg-2)] p-5"
    >
      <span className="text-[15px] text-[var(--sw-muted)]">Item {index + 1}</span>
      <input
        autoFocus
        placeholder="What was it?"
        aria-label="Item name"
        maxLength={120}
        value={item.name}
        onChange={(e) => onChange({ name: e.target.value })}
        className="border-0 border-b-2 border-[var(--sw-line-strong)] bg-transparent pb-1 text-[17px] font-medium placeholder:text-[var(--sw-muted)] focus:border-[var(--sw-accent)]"
      />
      <div className="flex items-end gap-3">
        <span className="pb-1 text-[20px] text-[var(--sw-muted)]">{symbol}</span>
        <input
          inputMode="decimal"
          placeholder="0.00"
          aria-label="Price"
          value={item.totalText}
          onChange={(e) => onChange({ totalText: e.target.value, unitText: "", qtyText: "1" })}
          className="min-w-0 flex-1 border-0 border-b-2 border-[var(--sw-line-strong)] bg-transparent pb-1 text-[28px] font-bold tabular-nums placeholder:text-[var(--sw-muted)] focus:border-[var(--sw-accent)]"
        />
      </div>
      <div className="mt-auto flex items-center justify-end gap-3">
        {onCancel && (
          <button type="button" onClick={onCancel} className="px-3 py-2 text-[17px] text-[var(--sw-muted)] hover:text-[var(--sw-fg)]">
            Cancel
          </button>
        )}
        <button
          type="button"
          disabled={!ready}
          onClick={onDone}
          className={cn(ROUND_BTN, "w-auto gap-1.5 px-5 text-[17px] font-bold disabled:opacity-40", ready && "text-[var(--sw-pos)]")}
        >
          <Check className="h-5 w-5" /> Add
        </button>
      </div>
    </motion.div>
  );
}
