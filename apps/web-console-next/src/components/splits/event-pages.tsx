"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { ChevronRight, MoreHorizontal, PartyPopper, Plus } from "lucide-react";
import type { SplitEvent, SplitExpense, SplitGroup } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import { formatCents, formatShortDate } from "@/lib/splits-format";
import { BackIcon, ROUND_BTN, TapName } from "./kit";
import { SwAvatar } from "./sw-ui";
import { phaseWords, SaveTile, SavingRow, type RowSave } from "./save-into-row";

/**
 * Group events (a party, a trip day): a tag on a group's expenses so they can
 * be tracked together. Two phone pages that slide in like People / Balances:
 * the group's events list, and one event's page. Balances stay group-wide.
 */

const PAGE =
  "fixed inset-0 z-[58] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]";
const SECTION = "px-4 pb-1.5 pt-5 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";

const slide = {
  initial: { x: "100%" },
  animate: { x: 0 },
  exit: { x: "100%" },
  transition: { duration: 0.28, ease: [0.2, 0.8, 0.2, 1] as [number, number, number, number] },
};

/** Expenses of one event, and the money totals the pages show. */
export function eventStats(expenses: SplitExpense[], actorUserId: string) {
  const byCur = new Map<string, number>();
  for (const e of expenses) byCur.set(e.currency, (byCur.get(e.currency) ?? 0) + 1);
  const currency = [...byCur.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const main = currency ? expenses.filter((e) => e.currency === currency) : [];
  let total = 0;
  let paid = 0;
  let share = 0;
  for (const e of main) {
    total += e.amountCents;
    paid += e.payers.find((p) => p.userId === actorUserId)?.paidCents ?? 0;
    share += e.shares.find((s) => s.userId === actorUserId)?.owedCents ?? 0;
  }
  return { currency, total, paid, share, net: paid - share, mixed: byCur.size > 1, main };
}

function dateRange(ev: SplitEvent): string {
  const fmt = (d: string, year: boolean) =>
    new Date(`${d}T00:00:00`).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      ...(year ? { year: "numeric" } : {}),
    });
  if (!ev.endDate || ev.endDate === ev.startDate) return fmt(ev.startDate, false);
  return `${fmt(ev.startDate, false)} – ${fmt(ev.endDate, false)}`;
}

function NetAmount({ net, currency }: { net: number; currency: string | null }) {
  if (!currency) return <p className="text-[15px] text-[var(--sw-muted)]">no expenses</p>;
  if (net === 0) return <p className="text-[15px] text-[var(--sw-muted)]">settled</p>;
  return (
    <>
      <p className={cn("text-[13px]", net > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]")}>
        {net > 0 ? "you get" : "your share"}
      </p>
      <p className={cn("text-[17px] font-bold", net > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]")}>
        {formatCents(Math.abs(net), currency)}
      </p>
    </>
  );
}

function PageHeader({ title, subtitle, onBack, action }: { title: string; subtitle: string; onBack: () => void; action?: React.ReactNode }) {
  return (
    <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,calc(env(safe-area-inset-top)_+_4px))]">
      <button type="button" aria-label="Back" onClick={onBack} className={ROUND_BTN}>
        <BackIcon />
      </button>
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-[20px] font-bold">{title}</h2>
        <p className="truncate text-[15px] text-[var(--sw-muted)]">{subtitle}</p>
      </div>
      {action}
    </header>
  );
}

// ── Events list ─────────────────────────────────────────────────────────────

export function EventsListPage({
  group,
  events,
  expenses,
  actorUserId,
  loading,
  onBack,
  onOpen,
  onCreate,
}: {
  group: SplitGroup;
  events: SplitEvent[];
  expenses: SplitExpense[];
  actorUserId: string;
  loading: boolean;
  onBack: () => void;
  onOpen: (eventId: string) => void;
  onCreate: (input: { name: string; emoji: string; startDate: string; endDate: string | null }) => Promise<void>;
}) {
  const [adding, setAdding] = React.useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = events.filter((e) => (e.endDate ?? e.startDate) >= today);
  const past = events.filter((e) => (e.endDate ?? e.startDate) < today);

  const row = (ev: SplitEvent) => {
    const tagged = expenses.filter((e) => e.eventId === ev.id);
    const st = eventStats(tagged, actorUserId);
    const count = Math.max(ev.expenseCount, tagged.length);
    return (
      <button
        key={ev.id}
        type="button"
        onClick={() => onOpen(ev.id)}
        className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-left transition-colors hover:bg-[var(--sw-bg-2)]"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--sw-tint)] text-[22px]">
          {ev.emoji}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[17px] font-bold">{ev.name}</p>
          <p className="truncate text-[15px] text-[var(--sw-muted)]">
            {dateRange(ev)} · {count === 0 ? "no expenses yet" : `${count} expense${count === 1 ? "" : "s"}`}
            {st.currency && st.total > 0 ? ` · ${formatCents(st.total, st.currency)}` : ""}
          </p>
        </div>
        <div className="shrink-0 text-right">{count > 0 && <NetAmount net={st.net} currency={st.currency} />}</div>
        <ChevronRight className="h-5 w-5 shrink-0 text-[var(--sw-muted)]" />
      </button>
    );
  };

  return (
    <motion.div {...slide} className={PAGE} role="dialog" aria-label={`${group.name}: events`}>
      <PageHeader
        title="Events"
        subtitle={group.name}
        onBack={onBack}
        action={
          <button type="button" aria-label="New event" onClick={() => setAdding(true)} className={ROUND_BTN}>
            <Plus className="h-6 w-6" />
          </button>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto pb-[calc(env(safe-area-inset-bottom)+24px)]">
        {adding && <NewEventForm onCancel={() => setAdding(false)} onSave={async (v) => { await onCreate(v); setAdding(false); }} />}
        {loading && events.length === 0 ? (
          <p className="px-4 py-6 text-[15px] text-[var(--sw-muted)]">Loading events…</p>
        ) : events.length === 0 && !adding ? (
          <div className="flex flex-col items-center px-8 py-14 text-center">
            <PartyPopper className="h-12 w-12 text-[var(--sw-accent)]" />
            <p className="mt-4 text-[17px] font-bold">Track a party or a trip day</p>
            <p className="mt-1 text-[15px] text-[var(--sw-muted)]">
              Make an event, then add expenses to it. You&rsquo;ll see what it cost and who paid, while balances stay with the group.
            </p>
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="mt-5 rounded-full bg-[var(--sw-main)] px-5 py-2 text-[15px] font-bold text-[var(--sw-on-main)]"
            >
              New event
            </button>
          </div>
        ) : (
          <>
            {upcoming.length > 0 && (
              <>
                <p className={SECTION}>Upcoming &amp; active</p>
                <div className="border-t border-[var(--sw-line)]">{upcoming.map(row)}</div>
              </>
            )}
            {past.length > 0 && (
              <>
                <p className={SECTION}>Past</p>
                <div className="border-t border-[var(--sw-line)]">{past.map(row)}</div>
              </>
            )}
            <p className="px-4 pt-4 text-[13px] text-[var(--sw-muted)]">
              An event&rsquo;s &ldquo;you get&rdquo; or &ldquo;your share&rdquo; is part of your group balance. Pay back with Settle up on the group.
            </p>
          </>
        )}
      </div>
    </motion.div>
  );
}

const EMOJIS = ["🎉", "🎂", "🍕", "🍻", "✈️", "🏖️", "🎄", "🪔", "🎬", "⚽", "🏕️", "💍"];

export function NewEventForm({
  initial,
  onCancel,
  onSave,
  saveLabel = "Create event",
}: {
  initial?: { name: string; emoji: string; startDate: string; endDate: string | null };
  onCancel: () => void;
  onSave: (v: { name: string; emoji: string; startDate: string; endDate: string | null }) => Promise<void>;
  saveLabel?: string;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [name, setName] = React.useState(initial?.name ?? "");
  const [emoji, setEmoji] = React.useState(initial?.emoji ?? "🎉");
  const [startDate, setStartDate] = React.useState(initial?.startDate ?? today);
  const [endDate, setEndDate] = React.useState(initial?.endDate ?? "");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const INPUT =
    "w-full rounded-xl border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-3 py-2 text-[17px] outline-none focus:border-[var(--sw-accent)]";
  return (
    <form
      className="space-y-3 border-b border-[var(--sw-line)] bg-[var(--sw-bg-2)] px-4 py-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return setError("Give the event a name.");
        if (endDate && endDate < startDate) return setError("The end date is before the start date.");
        setBusy(true);
        setError(null);
        try {
          await onSave({ name: name.trim(), emoji, startDate, endDate: endDate || null });
        } catch {
          setError("Could not save the event. Try again.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {EMOJIS.map((em) => (
          <button
            key={em}
            type="button"
            aria-label={`Icon ${em}`}
            aria-pressed={emoji === em}
            onClick={() => setEmoji(em)}
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[20px]",
              emoji === em ? "bg-[var(--sw-tint)] ring-2 ring-[var(--sw-accent)]" : "bg-[var(--sw-bg)]",
            )}
          >
            {em}
          </button>
        ))}
      </div>
      <input id="event-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Sam's birthday party" aria-label="Event name" className={INPUT} />
      <div className="flex gap-3">
        <label className="min-w-0 flex-1 text-[13px] font-bold uppercase text-[var(--sw-muted)]">
          Starts
          <input id="event-start" type="date" value={startDate} onChange={(e) => e.target.value && setStartDate(e.target.value)} className={cn(INPUT, "mt-1 font-normal normal-case")} />
        </label>
        <label className="min-w-0 flex-1 text-[13px] font-bold uppercase text-[var(--sw-muted)]">
          Ends (optional)
          <input id="event-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={cn(INPUT, "mt-1 font-normal normal-case")} />
        </label>
      </div>
      {error && <p className="text-[15px] text-[var(--sw-neg)]">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-full border border-[var(--sw-line-strong)] px-4 py-1.5 text-[15px] font-bold">
          Cancel
        </button>
        <button type="submit" disabled={busy} className="rounded-full bg-[var(--sw-main)] px-4 py-1.5 text-[15px] font-bold text-[var(--sw-on-main)] disabled:opacity-50">
          {busy ? "Saving…" : saveLabel}
        </button>
      </div>
    </form>
  );
}

// ── One event ───────────────────────────────────────────────────────────────

export function EventPage({
  group,
  event,
  expenses,
  actorUserId,
  memberNames,
  chart,
  onBack,
  onAddExpense,
  onOpenExpense,
  saveOf,
  onSave,
  onDelete,
}: {
  group: SplitGroup;
  event: SplitEvent;
  /** Only this event's expenses. */
  expenses: SplitExpense[];
  actorUserId: string;
  memberNames: Map<string, string>;
  chart: React.ReactNode;
  onBack: () => void;
  onAddExpense: () => void;
  onOpenExpense: (e: SplitExpense) => void;
  /** How the save of a new split is going, for its row. */
  saveOf: (id: string) => RowSave | undefined;
  onSave: (v: { name: string; emoji: string; startDate: string; endDate: string | null }) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [menu, setMenu] = React.useState(false);
  const [editing, setEditing] = React.useState(false);
  const st = eventStats(expenses, actorUserId);
  const cur = st.currency ?? group.defaultCurrency;

  const people = React.useMemo(() => {
    const m = new Map<string, { paid: number; share: number }>();
    for (const e of st.main) {
      for (const p of e.payers) {
        const r = m.get(p.userId) ?? { paid: 0, share: 0 };
        r.paid += p.paidCents;
        m.set(p.userId, r);
      }
      for (const s of e.shares) {
        const r = m.get(s.userId) ?? { paid: 0, share: 0 };
        r.share += s.owedCents;
        m.set(s.userId, r);
      }
    }
    return [...m.entries()]
      .map(([userId, v]) => ({ userId, ...v, net: v.paid - v.share }))
      .sort((a, b) => (a.userId === actorUserId ? -1 : b.userId === actorUserId ? 1 : b.net - a.net));
  }, [st.main, actorUserId]);

  const sorted = [...expenses].sort((a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.createdAt.localeCompare(a.createdAt));
  const people_n = new Set(people.map((p) => p.userId)).size;

  return (
    <motion.div {...slide} className={PAGE} role="dialog" aria-label={`${group.name}: ${event.name}`}>
      <PageHeader
        title={group.name}
        subtitle="Event"
        onBack={onBack}
        action={
          <div className="relative">
            <button type="button" aria-label="Event options" aria-expanded={menu} onClick={() => setMenu((v) => !v)} className={ROUND_BTN}>
              <MoreHorizontal className="h-6 w-6" />
            </button>
            {menu && (
              <div className="absolute right-0 top-11 z-10 w-48 overflow-hidden rounded-2xl border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] shadow-lg">
                <button type="button" onClick={() => { setMenu(false); setEditing(true); }} className="block w-full px-4 py-3 text-left text-[15px] hover:bg-[var(--sw-bg-2)]">
                  Edit event
                </button>
                <button type="button" onClick={() => { setMenu(false); void onDelete(); }} className="block w-full border-t border-[var(--sw-line)] px-4 py-3 text-left text-[15px] text-[var(--sw-neg)] hover:bg-[var(--sw-bg-2)]">
                  Delete event
                </button>
              </div>
            )}
          </div>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto pb-[calc(env(safe-area-inset-bottom)+96px)]">
        {editing ? (
          <NewEventForm
            initial={{ name: event.name, emoji: event.emoji, startDate: event.startDate, endDate: event.endDate }}
            saveLabel="Save"
            onCancel={() => setEditing(false)}
            onSave={async (v) => {
              await onSave(v);
              setEditing(false);
            }}
          />
        ) : (
          <div className="flex items-center gap-3 px-4 pt-5">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[12px] bg-[var(--sw-tint)] text-[30px]">{event.emoji}</span>
            <div className="min-w-0">
              <h1 className="text-[22px] font-bold leading-tight [text-wrap:balance]">{event.name}</h1>
              <p className="text-[15px] text-[var(--sw-muted)]">
                {dateRange(event)}
                {people_n > 0 ? ` · ${people_n} ${people_n === 1 ? "person" : "people"}` : ""}
              </p>
            </div>
          </div>
        )}

        <div className="mt-5 grid grid-cols-3 border-y border-[var(--sw-line)]">
          {(
            [
              ["Total spent", st.total, ""],
              ["Your share", st.share, ""],
              ["You paid", st.paid, st.paid > 0 ? "text-[var(--sw-pos)]" : ""],
            ] as const
          ).map(([label, v, tone], i) => (
            <div key={label} className={cn("px-2 py-3 text-center", i < 2 && "border-r border-[var(--sw-line)]")}>
              <p className="text-[13px] text-[var(--sw-muted)]">{label}</p>
              <p className={cn("text-[17px] font-bold tabular-nums", tone)}>{formatCents(v, cur)}</p>
            </div>
          ))}
        </div>
        {st.mixed && <p className="px-4 pt-2 text-[13px] text-[var(--sw-muted)]">Totals show {cur} expenses only.</p>}

        {expenses.length > 0 && (
          <>
            <div className="px-4 pt-5">{chart}</div>
            <p className={SECTION}>By person · paid / share</p>
            <ul className="border-t border-[var(--sw-line)]">
              {people.map((p) => {
                const name = p.userId === actorUserId ? "You" : (memberNames.get(p.userId) ?? "Someone");
                return (
                  <li key={p.userId} className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-2.5">
                    <TapName userId={p.userId} className="!mx-0 !px-0 shrink-0 rounded-full"><SwAvatar name={name} seed={p.userId} size={32} /></TapName>
                    <span className="min-w-0 flex-1 truncate text-[17px]"><TapName userId={p.userId}>{name}</TapName></span>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className={cn("text-[15px] font-bold", p.net > 0 ? "text-[var(--sw-pos)]" : p.net < 0 ? "text-[var(--sw-neg)]" : "text-[var(--sw-muted)]")}>
                        {p.net > 0 ? "+" : p.net < 0 ? "−" : ""}
                        {formatCents(Math.abs(p.net), cur)}
                      </p>
                      <p className="text-[13px] text-[var(--sw-muted)]">
                        {formatCents(p.paid, cur)} / {formatCents(p.share, cur)}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        <p className={SECTION}>
          Expenses{expenses.length > 0 ? ` · ${expenses.length}` : ""}
        </p>
        {sorted.length === 0 ? (
          <p className="border-t border-[var(--sw-line)] px-4 py-5 text-[15px] text-[var(--sw-muted)]">
            No expenses in this event yet. Add one here, or pick this event when you add or edit an expense.
          </p>
        ) : (
          <div className="border-t border-[var(--sw-line)]">
            {sorted.map((exp) => {
              const { month, day } = formatShortDate(exp.expenseDate);
              const paid = exp.payers.find((p) => p.userId === actorUserId)?.paidCents ?? 0;
              const owed = exp.shares.find((s) => s.userId === actorUserId)?.owedCents ?? 0;
              const net = paid - owed;
              const payer = exp.paidByUserId === actorUserId ? "You" : (memberNames.get(exp.paidByUserId) ?? "Someone").split(" ")[0];
              return (
                <SavingRow key={exp.id} state={saveOf(exp.id)}>
                {(phase) => (
                <button
                  type="button"
                  data-expense-row={exp.id}
                  onClick={() => onOpenExpense(exp)}
                  className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-left transition-colors hover:bg-[var(--sw-bg-2)]"
                >
                  <div className="w-9 shrink-0 text-center leading-tight text-[var(--sw-muted)]">
                    <div className="text-[13px] capitalize">{month.toLowerCase()}</div>
                    <div className="text-[17px]">{day}</div>
                  </div>
                  <SaveTile category={exp.category} phase={phase} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[17px]">{exp.description}</p>
                    <p className="truncate text-[15px] text-[var(--sw-muted)]">
                      {phaseWords(phase) ?? (phase === "stopped" ? "Not saved yet" : `${payer} paid ${formatCents(exp.amountCents, exp.currency)}`)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    {net === 0 ? (
                      <p className="text-[15px] text-[var(--sw-muted)]">{paid || owed ? "no balance" : "not involved"}</p>
                    ) : (
                      <NetAmount net={net} currency={exp.currency} />
                    )}
                  </div>
                </button>
                )}
                </SavingRow>
              );
            })}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={onAddExpense}
        className="fixed bottom-[calc(env(safe-area-inset-bottom)+20px)] right-[max(16px,env(safe-area-inset-right))] z-[59] inline-flex items-center gap-2 rounded-full bg-[var(--sw-main)] px-5 py-3 text-[17px] font-bold text-[var(--sw-on-main)] shadow-lg"
      >
        <Plus className="h-5 w-5" /> Add to event
      </button>
    </motion.div>
  );
}
