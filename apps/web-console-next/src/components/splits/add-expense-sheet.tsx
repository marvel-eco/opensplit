"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Plus, Repeat, X } from "lucide-react";
import type {
  CreateSplitExpenseRequest,
  RecurringCadence,
  SplitExpenseCategory,
  SplitGroup,
  SplitMethod,
  SplitParticipantInput,
} from "@saas/contracts/splits";
import { CATEGORY_META, CURRENCIES, formatCents } from "@/lib/splits-format";
import { cn } from "@/lib/cn";

export interface ParticipantOption {
  userId: string;
  displayName: string;
  avatarColor: string;
}

interface AddExpenseSheetProps {
  open: boolean;
  onClose: () => void;
  groups: SplitGroup[];
  defaultGroupId: string | null;
  actorUserId: string;
  actorName: string;
  allParticipants: ParticipantOption[];
  onSubmit: (
    payload: CreateSplitExpenseRequest,
    recurring?: { cadence: RecurringCadence; nextRunDate: string } | null,
  ) => Promise<void>;
}

const SPLIT_METHODS: Array<{ id: SplitMethod; label: string; short: string }> = [
  { id: "equal", label: "Equally", short: "=" },
  { id: "exact", label: "Exact", short: "$1.23" },
  { id: "percentage", label: "Percent", short: "%" },
  { id: "shares", label: "Shares", short: "1×" },
  { id: "itemized", label: "Itemized", short: "List" },
];

export function AddExpenseSheet({
  open,
  onClose,
  groups,
  defaultGroupId,
  actorUserId,
  actorName,
  allParticipants,
  onSubmit,
}: AddExpenseSheetProps) {
  const [groupId, setGroupId] = React.useState<string>(defaultGroupId ?? groups[0]?.id ?? "");
  const [description, setDescription] = React.useState("");
  const [amountStr, setAmountStr] = React.useState("");
  const [currency, setCurrency] = React.useState("USD");
  const [category, setCategory] = React.useState<SplitExpenseCategory>("food");
  const [splitMethod, setSplitMethod] = React.useState<SplitMethod>("equal");
  const [paidByUserId, setPaidByUserId] = React.useState(actorUserId);
  const [expenseDate, setExpenseDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = React.useState("");
  const [isRecurring, setIsRecurring] = React.useState(false);
  const [cadence, setCadence] = React.useState<RecurringCadence>("monthly");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const selectedGroup = React.useMemo(
    () => groups.find((g) => g.id === groupId) ?? null,
    [groups, groupId],
  );

  const availableMembers = React.useMemo<ParticipantOption[]>(() => {
    if (selectedGroup && selectedGroup.members.length > 0) {
      return selectedGroup.members.map((m) => ({
        userId: m.userId,
        displayName: m.userId === actorUserId ? `${m.displayName} (You)` : m.displayName,
        avatarColor: m.avatarColor,
      }));
    }
    const base = allParticipants.length > 0 ? allParticipants : [];
    const hasActor = base.some((p) => p.userId === actorUserId);
    return hasActor
      ? base
      : [{ userId: actorUserId, displayName: `${actorName} (You)`, avatarColor: "#1CC29F" }, ...base];
  }, [selectedGroup, allParticipants, actorUserId, actorName]);

  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [exactMap, setExactMap] = React.useState<Record<string, string>>({});
  const [pctMap, setPctMap] = React.useState<Record<string, string>>({});
  const [sharesMap, setSharesMap] = React.useState<Record<string, string>>({});
  const [itemMap, setItemMap] = React.useState<Record<string, Array<{ label: string; amount: string }>>>({});

  React.useEffect(() => {
    if (open) {
      const targetGroupId = defaultGroupId ?? groups[0]?.id ?? "";
      setGroupId(targetGroupId);
      const grp = groups.find((g) => g.id === targetGroupId);
      if (grp) setCurrency(grp.defaultCurrency);
      setPaidByUserId(actorUserId);
      setError(null);
    }
  }, [open, defaultGroupId, groups, actorUserId]);

  React.useEffect(() => {
    const ids = availableMembers.map((m) => m.userId);
    setSelectedIds(ids);
    const defaultShares: Record<string, string> = {};
    const defaultItems: Record<string, Array<{ label: string; amount: string }>> = {};
    for (const id of ids) {
      defaultShares[id] = "1";
      defaultItems[id] = [{ label: "Item", amount: "" }];
    }
    setSharesMap(defaultShares);
    setItemMap(defaultItems);
  }, [availableMembers]);

  const amountCents = React.useMemo(() => {
    const parsed = Number.parseFloat(amountStr);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round(parsed * 100);
  }, [amountStr]);

  const toggleParticipant = (uid: string) => {
    setSelectedIds((prev) =>
      prev.includes(uid) ? (prev.length > 1 ? prev.filter((id) => id !== uid) : prev) : [...prev, uid],
    );
  };

  // Live validation indicator
  const splitSummary = React.useMemo(() => {
    if (amountCents <= 0 || selectedIds.length === 0) {
      return { valid: false, label: "Enter an amount above" };
    }
    if (splitMethod === "equal") {
      const each = Math.round(amountCents / selectedIds.length);
      return {
        valid: true,
        label: `${formatCents(each, currency)} / person (${selectedIds.length} ${selectedIds.length === 1 ? "person" : "people"})`,
      };
    }
    if (splitMethod === "exact") {
      const sum = selectedIds.reduce(
        (acc, id) => acc + Math.round((Number.parseFloat(exactMap[id] ?? "0") || 0) * 100),
        0,
      );
      const diff = amountCents - sum;
      return diff === 0
        ? { valid: true, label: "Exact amounts match total" }
        : {
            valid: false,
            label:
              diff > 0
                ? `${formatCents(diff, currency)} left to allocate`
                : `${formatCents(-diff, currency)} over total`,
          };
    }
    if (splitMethod === "percentage") {
      const sum = selectedIds.reduce(
        (acc, id) => acc + Math.round((Number.parseFloat(pctMap[id] ?? "0") || 0) * 100),
        0,
      );
      const diff = 10000 - sum;
      return diff === 0
        ? { valid: true, label: "100.00% allocated" }
        : {
            valid: false,
            label: `${(Math.abs(diff) / 100).toFixed(2)}% ${diff > 0 ? "left" : "over"}`,
          };
    }
    if (splitMethod === "shares") {
      const totalShares = selectedIds.reduce(
        (acc, id) => acc + (Number.parseFloat(sharesMap[id] ?? "0") || 0),
        0,
      );
      return totalShares > 0
        ? { valid: true, label: `${totalShares} total shares` }
        : { valid: false, label: "Total shares must be > 0" };
    }
    // itemized
    const sum = selectedIds.reduce((acc, id) => {
      const items = itemMap[id] ?? [];
      return (
        acc +
        items.reduce((s, it) => s + Math.round((Number.parseFloat(it.amount) || 0) * 100), 0)
      );
    }, 0);
    const diff = amountCents - sum;
    return diff === 0
      ? { valid: true, label: "Itemized totals match" }
      : {
          valid: false,
          label:
            diff > 0
              ? `${formatCents(diff, currency)} left to assign`
              : `${formatCents(-diff, currency)} over total`,
        };
  }, [amountCents, selectedIds, splitMethod, exactMap, pctMap, sharesMap, itemMap, currency]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) {
      setError("Add a short description (e.g. Dinner, Groceries, Cab)");
      return;
    }
    if (amountCents <= 0) {
      setError("Enter a valid positive amount");
      return;
    }
    if (!splitSummary.valid) {
      setError(splitSummary.label);
      return;
    }

    const participants: SplitParticipantInput[] = selectedIds.map((uid) => {
      if (splitMethod === "exact") {
        return {
          userId: uid,
          exactCents: Math.round((Number.parseFloat(exactMap[uid] ?? "0") || 0) * 100),
        };
      }
      if (splitMethod === "percentage") {
        return {
          userId: uid,
          percentage: Number.parseFloat(pctMap[uid] ?? "0") || 0,
        };
      }
      if (splitMethod === "shares") {
        return {
          userId: uid,
          shares: Number.parseFloat(sharesMap[uid] ?? "1") || 1,
        };
      }
      if (splitMethod === "itemized") {
        return {
          userId: uid,
          items: (itemMap[uid] ?? []).map((it) => ({
            label: it.label.trim() || "Item",
            amountCents: Math.round((Number.parseFloat(it.amount) || 0) * 100),
          })),
        };
      }
      return { userId: uid };
    });

    const payload: CreateSplitExpenseRequest = {
      groupId: groupId || null,
      description: description.trim(),
      category,
      currency,
      amountCents,
      splitMethod,
      paidByUserId,
      participants,
      expenseDate,
      notes: notes.trim() || null,
    };

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(payload, isRecurring ? { cadence, nextRunDate: expenseDate } : null);
      setDescription("");
      setAmountStr("");
      setNotes("");
      setIsRecurring(false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save expense");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 backdrop-blur-xs"
          />
          <motion.div
            initial={{ y: "100%", opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 34 }}
            className="relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border bg-background shadow-2xl md:rounded-2xl"
          >
            {/* Drag pill + header */}
            <div className="flex flex-col items-center border-b px-5 pb-3 pt-2.5">
              <div className="mb-2 h-1.5 w-10 rounded-full bg-muted md:hidden" />
              <div className="flex w-full items-center justify-between">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-full p-1.5 text-muted-foreground transition hover:bg-muted"
                  aria-label="Close"
                >
                  <X className="h-5 w-5" />
                </button>
                <h2 className="text-base font-semibold tracking-tight">Add an expense</h2>
                <button
                  type="submit"
                  form="add-expense-form"
                  disabled={submitting}
                  className="rounded-full bg-[#1CC29F] px-4 py-1.5 text-sm font-semibold text-white shadow-sm transition active:scale-95 disabled:opacity-50"
                >
                  {submitting ? "Saving…" : "Save"}
                </button>
              </div>
            </div>

            <form
              id="add-expense-form"
              onSubmit={handleSubmit}
              className="flex-1 space-y-5 overflow-y-auto px-5 py-4 pb-safe"
            >
              {/* Group selector */}
              {groups.length > 0 && (
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-muted-foreground">With</span>
                  <select
                    value={groupId}
                    onChange={(e) => {
                      setGroupId(e.target.value);
                      const grp = groups.find((g) => g.id === e.target.value);
                      if (grp) setCurrency(grp.defaultCurrency);
                    }}
                    className="flex-1 rounded-full border bg-secondary/50 px-3 py-1.5 text-sm font-medium outline-none focus:ring-2 focus:ring-[#1CC29F]"
                  >
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Splitwise iconic description + huge amount input */}
              <div className="space-y-3 rounded-2xl border bg-card p-4 shadow-xs">
                <div className="flex items-center gap-3">
                  <div
                    className={cn(
                      "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-2xl",
                      CATEGORY_META[category].bg,
                    )}
                  >
                    {CATEGORY_META[category].emoji}
                  </div>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Enter a description"
                    autoFocus
                    className="w-full border-b bg-transparent pb-1.5 text-base font-medium outline-none placeholder:text-muted-foreground/70 focus:border-[#1CC29F]"
                  />
                </div>

                <div className="flex items-center gap-3">
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="h-12 w-20 shrink-0 rounded-xl border bg-secondary/60 px-2 text-center text-sm font-semibold outline-none focus:ring-2 focus:ring-[#1CC29F]"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0.01"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    placeholder="0.00"
                    className="w-full border-b bg-transparent pb-1 text-3xl font-bold tabular-nums tracking-tight outline-none placeholder:text-muted-foreground/40 focus:border-[#1CC29F]"
                  />
                </div>

                {/* Category pills */}
                <div className="flex gap-1.5 overflow-x-auto pt-1">
                  {(Object.keys(CATEGORY_META) as SplitExpenseCategory[]).map((cat) => {
                    const meta = CATEGORY_META[cat];
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={cn(
                          "flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition active:scale-95",
                          active
                            ? "bg-[#1CC29F] text-white shadow-xs"
                            : "bg-secondary text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <span>{meta.emoji}</span>
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Paid by + Date */}
              <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
                <span className="text-muted-foreground">Paid by</span>
                <select
                  value={paidByUserId}
                  onChange={(e) => setPaidByUserId(e.target.value)}
                  className="rounded-lg border bg-secondary/60 px-2.5 py-1 font-semibold outline-none focus:ring-2 focus:ring-[#1CC29F]"
                >
                  {availableMembers.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
                <span className="text-muted-foreground">on</span>
                <input
                  type="date"
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  className="rounded-lg border bg-secondary/60 px-2.5 py-1 text-xs font-medium outline-none focus:ring-2 focus:ring-[#1CC29F]"
                />
              </div>

              {/* Animated Split Method Switcher */}
              <div className="space-y-3">
                <div className="relative grid grid-cols-5 rounded-xl bg-secondary p-1">
                  {SPLIT_METHODS.map((m) => {
                    const active = splitMethod === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSplitMethod(m.id)}
                        className={cn(
                          "relative z-10 rounded-lg py-1.5 text-xs font-semibold transition-colors",
                          active ? "text-white" : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {active && (
                          <motion.span
                            layoutId="splitMethodPill"
                            transition={{ type: "spring", stiffness: 420, damping: 32 }}
                            className="absolute inset-0 -z-10 rounded-lg bg-[#1CC29F] shadow-xs"
                          />
                        )}
                        {m.label}
                      </button>
                    );
                  })}
                </div>

                {/* Live balance validation pill */}
                <div
                  className={cn(
                    "flex items-center justify-between rounded-xl px-3.5 py-2 text-xs font-medium",
                    splitSummary.valid
                      ? "bg-[#1CC29F]/12 text-[#149A7E] dark:text-[#1CC29F]"
                      : "bg-[#FF652F]/12 text-[#D94E1F] dark:text-[#FF7849]",
                  )}
                >
                  <span>{splitSummary.label}</span>
                  {splitSummary.valid && <Check className="h-4 w-4" />}
                </div>

                {/* Participants list */}
                <div className="divide-y rounded-2xl border bg-card">
                  {availableMembers.map((member) => {
                    const checked = selectedIds.includes(member.userId);
                    return (
                      <div key={member.userId} className="p-3">
                        <div className="flex items-center justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => toggleParticipant(member.userId)}
                            className="flex flex-1 items-center gap-3 text-left"
                          >
                            <span
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                              style={{ backgroundColor: member.avatarColor }}
                            >
                              {member.displayName.slice(0, 2).toUpperCase()}
                            </span>
                            <span className="truncate text-sm font-medium">
                              {member.displayName}
                            </span>
                          </button>

                          {splitMethod === "equal" && (
                            <button
                              type="button"
                              onClick={() => toggleParticipant(member.userId)}
                              className={cn(
                                "flex h-6 w-6 items-center justify-center rounded-full border transition",
                                checked
                                  ? "border-[#1CC29F] bg-[#1CC29F] text-white"
                                  : "border-muted-foreground/40",
                              )}
                            >
                              {checked && <Check className="h-3.5 w-3.5" />}
                            </button>
                          )}

                          {splitMethod === "exact" && checked && (
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="0.00"
                              value={exactMap[member.userId] ?? ""}
                              onChange={(e) =>
                                setExactMap((p) => ({ ...p, [member.userId]: e.target.value }))
                              }
                              className="w-24 rounded-lg border bg-background px-2.5 py-1 text-right text-sm tabular-nums outline-none focus:ring-2 focus:ring-[#1CC29F]"
                            />
                          )}

                          {splitMethod === "percentage" && checked && (
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                max="100"
                                placeholder="0"
                                value={pctMap[member.userId] ?? ""}
                                onChange={(e) =>
                                  setPctMap((p) => ({ ...p, [member.userId]: e.target.value }))
                                }
                                className="w-20 rounded-lg border bg-background px-2 py-1 text-right text-sm tabular-nums outline-none focus:ring-2 focus:ring-[#1CC29F]"
                              />
                              <span className="text-xs text-muted-foreground">%</span>
                            </div>
                          )}

                          {splitMethod === "shares" && checked && (
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                value={sharesMap[member.userId] ?? "1"}
                                onChange={(e) =>
                                  setSharesMap((p) => ({ ...p, [member.userId]: e.target.value }))
                                }
                                className="w-16 rounded-lg border bg-background px-2 py-1 text-right text-sm tabular-nums outline-none focus:ring-2 focus:ring-[#1CC29F]"
                              />
                              <span className="text-xs text-muted-foreground">sh</span>
                            </div>
                          )}
                        </div>

                        {splitMethod === "itemized" && checked && (
                          <div className="mt-2.5 space-y-1.5 pl-11">
                            {(itemMap[member.userId] ?? []).map((item, idx) => (
                              <div key={idx} className="flex items-center gap-2">
                                <input
                                  type="text"
                                  placeholder="Item name"
                                  value={item.label}
                                  onChange={(e) =>
                                    setItemMap((prev) => {
                                      const copy = [...(prev[member.userId] ?? [])];
                                      copy[idx] = { ...copy[idx]!, label: e.target.value };
                                      return { ...prev, [member.userId]: copy };
                                    })
                                  }
                                  className="flex-1 rounded-lg border bg-background px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-[#1CC29F]"
                                />
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  placeholder="0.00"
                                  value={item.amount}
                                  onChange={(e) =>
                                    setItemMap((prev) => {
                                      const copy = [...(prev[member.userId] ?? [])];
                                      copy[idx] = { ...copy[idx]!, amount: e.target.value };
                                      return { ...prev, [member.userId]: copy };
                                    })
                                  }
                                  className="w-20 rounded-lg border bg-background px-2 py-1 text-right text-xs tabular-nums outline-none focus:ring-1 focus:ring-[#1CC29F]"
                                />
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={() =>
                                setItemMap((prev) => ({
                                  ...prev,
                                  [member.userId]: [
                                    ...(prev[member.userId] ?? []),
                                    { label: "", amount: "" },
                                  ],
                                }))
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#1CC29F] hover:underline"
                            >
                              <Plus className="h-3 w-3" /> Add item
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Recurring + Notes */}
              <div className="space-y-3 rounded-2xl border bg-card p-3.5">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <Repeat className="h-4 w-4 text-[#1CC29F]" />
                    Repeat this expense
                  </label>
                  <input
                    type="checkbox"
                    checked={isRecurring}
                    onChange={(e) => setIsRecurring(e.target.checked)}
                    className="h-4 w-4 accent-[#1CC29F]"
                  />
                </div>
                {isRecurring && (
                  <div className="flex gap-2 pt-1">
                    {(["weekly", "biweekly", "monthly", "yearly"] as RecurringCadence[]).map(
                      (c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setCadence(c)}
                          className={cn(
                            "rounded-full px-3 py-1 text-xs font-medium capitalize transition",
                            cadence === c
                              ? "bg-[#1CC29F] text-white"
                              : "bg-secondary text-muted-foreground",
                          )}
                        >
                          {c}
                        </button>
                      ),
                    )}
                  </div>
                )}
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Add notes or receipt link (optional)"
                  className="w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1CC29F]"
                />
              </div>

              {error && (
                <p className="rounded-xl bg-[#FF652F]/12 px-3.5 py-2 text-xs font-medium text-[#D94E1F]">
                  {error}
                </p>
              )}
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
