"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Calendar, NotebookPen, Plus, Repeat } from "lucide-react";
import { SwAvatar, SwModal, SW_BTN, SW_BTN_GREY, SW_BTN_TEAL, SW_INPUT } from "./sw-ui";
import type {
  CreateSplitExpenseRequest,
  RecurringCadence,
  SplitExpenseCategory,
  SplitExpense,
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
  /** When set, the sheet edits this expense instead of adding one. */
  editExpense?: SplitExpense | null;
  /** "Add again": start a new expense pre-filled from this one, dated today. */
  copyExpense?: SplitExpense | null;
  onSubmit: (
    payload: CreateSplitExpenseRequest,
    recurring?: { cadence: RecurringCadence; nextRunDate: string } | null,
  ) => Promise<void>;
}


export function AddExpenseSheet({
  open,
  onClose,
  groups,
  defaultGroupId,
  actorUserId,
  actorName,
  allParticipants,
  editExpense = null,
  copyExpense = null,
  onSubmit,
}: AddExpenseSheetProps) {
  const prefillRef = React.useRef<SplitExpense | null>(null);
  // Re-create an edited expense's split: equal when every share matches, exact otherwise.
  const applyPrefillSplit = (e: SplitExpense) => {
    setSelectedIds(e.shares.map((sh) => sh.userId));
    const owed = e.shares.map((sh) => sh.owedCents);
    const isEqual = owed.length > 0 && Math.max(...owed) - Math.min(...owed) <= 1;
    setSplitMethod(isEqual ? "equal" : "exact");
    setExactMap(Object.fromEntries(e.shares.map((sh) => [sh.userId, (sh.owedCents / 100).toFixed(2)])));
  };
  const [groupId, setGroupId] = React.useState<string>(defaultGroupId ?? groups[0]?.id ?? "");
  const [description, setDescription] = React.useState("");
  const [amountStr, setAmountStr] = React.useState("");
  const [currency, setCurrency] = React.useState("USD");
  const [category, setCategory] = React.useState<SplitExpenseCategory>("general");
  const [categoryTouched, setCategoryTouched] = React.useState(false);
  const amountRef = React.useRef<HTMLInputElement>(null);
  const descRef = React.useRef<HTMLInputElement>(null);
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

  const [multiPay, setMultiPay] = React.useState(false);
  const [payMap, setPayMap] = React.useState<Record<string, string>>({});
  const [receiptUrl, setReceiptUrl] = React.useState("");
  const [pickedPeople, setPickedPeople] = React.useState<ParticipantOption[]>([]);
  const [withQuery, setWithQuery] = React.useState("");
  const [withFocus, setWithFocus] = React.useState(false);

  const availableMembers = React.useMemo<ParticipantOption[]>(() => {
    if (selectedGroup && selectedGroup.members.length > 0) {
      return selectedGroup.members.map((m) => ({
        userId: m.userId,
        displayName: m.userId === actorUserId ? `${m.displayName} (You)` : m.displayName,
        avatarColor: m.avatarColor,
      }));
    }
    const me =
      allParticipants.find((p) => p.userId === actorUserId) ??
      { userId: actorUserId, displayName: `${actorName} (You)`, avatarColor: "#5bc5a7" };
    return [me, ...pickedPeople.filter((p) => p.userId !== actorUserId)];
  }, [selectedGroup, allParticipants, actorUserId, actorName, pickedPeople]);

  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [exactMap, setExactMap] = React.useState<Record<string, string>>({});
  const [pctMap, setPctMap] = React.useState<Record<string, string>>({});
  const [sharesMap, setSharesMap] = React.useState<Record<string, string>>({});
  const [itemMap, setItemMap] = React.useState<Record<string, Array<{ label: string; amount: string }>>>({});

  React.useEffect(() => {
    if (!open) return;
    setWithQuery("");
    setError(null);
    setCategoryTouched(!!(editExpense ?? copyExpense));
    // Phones: amount first (number pad); desktop: description first.
    setTimeout(() => {
      const phone = window.matchMedia("(max-width: 767px)").matches;
      (phone ? amountRef.current : descRef.current)?.focus();
    }, 320);
    if (editExpense ?? copyExpense) {
      const e = (editExpense ?? copyExpense)!;
      prefillRef.current = e;
      setGroupId(e.groupId ?? "");
      setPickedPeople(
        e.groupId
          ? []
          : e.shares
              .filter((sh) => sh.userId !== actorUserId)
              .map(
                (sh) =>
                  allParticipants.find((p) => p.userId === sh.userId) ?? {
                    userId: sh.userId,
                    displayName: sh.userId.slice(0, 8),
                    avatarColor: "#999",
                  },
              ),
      );
      setDescription(e.description);
      setAmountStr((e.amountCents / 100).toFixed(2));
      setCurrency(e.currency);
      setCategory(e.category);
      setPaidByUserId(e.paidByUserId);
      setExpenseDate(editExpense ? e.expenseDate.slice(0, 10) : new Date().toISOString().slice(0, 10));
      setNotes(e.notes ?? "");
      setReceiptUrl(e.receiptUrl ?? "");
      setMultiPay(e.payers.length > 1);
      setPayMap(Object.fromEntries(e.payers.map((p) => [p.userId, (p.paidCents / 100).toFixed(2)])));
      setIsRecurring(false);
      applyPrefillSplit(e);
      return;
    }
    prefillRef.current = null;
    setPickedPeople([]);
    // Smart defaults: the open group, else the group you last added to.
    const last = readLastAdd();
    const targetGroupId =
      defaultGroupId ?? (last.groupId && groups.some((g) => g.id === last.groupId) ? last.groupId : "");
    setGroupId(targetGroupId);
    const grp = groups.find((g) => g.id === targetGroupId);
    if (grp) setCurrency(grp.defaultCurrency);
    else if (last.currency) setCurrency(last.currency);
    setPaidByUserId(actorUserId);
    setCategory("general");
    setDescription("");
    setAmountStr("");
    setNotes("");
    setReceiptUrl("");
    setMultiPay(false);
    setPayMap({});
    setSplitMethod("equal");
  }, [open, editExpense, copyExpense]);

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
    if (prefillRef.current) {
      applyPrefillSplit(prefillRef.current);
      prefillRef.current = null;
    }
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
    const payersPayload = multiPay
      ? Object.entries(payMap)
          .map(([userId, v]) => ({ userId, paidCents: Math.round((Number.parseFloat(v) || 0) * 100) }))
          .filter((p) => p.paidCents > 0)
      : null;
    if (payersPayload) {
      const paidSum = payersPayload.reduce((a, p) => a + p.paidCents, 0);
      if (paidSum !== amountCents) {
        setError(
          `The payments add up to ${formatCents(paidSum, currency)}, not ${formatCents(amountCents, currency)}.`,
        );
        return;
      }
    }
    const trimmedReceipt = receiptUrl.trim();
    if (trimmedReceipt && !/^https?:\/\//i.test(trimmedReceipt)) {
      setError("A receipt link must start with http:// or https://");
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
      paidByUserId: payersPayload
        ? [...payersPayload].sort((a, b) => b.paidCents - a.paidCents)[0]!.userId
        : paidByUserId,
      ...(payersPayload ? { payers: payersPayload } : {}),
      receiptUrl: trimmedReceipt || null,
      participants,
      expenseDate,
      notes: notes.trim() || null,
    };

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(payload, isRecurring ? { cadence, nextRunDate: expenseDate } : null);
      if (!editExpense) writeLastAdd({ groupId: groupId || null, currency });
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


  const [showCategories, setShowCategories] = React.useState(false);
  const [showMore, setShowMore] = React.useState(false);
  React.useEffect(() => {
    if (!open) {
      setShowCategories(false);
      setShowMore(false);
    }
  }, [open]);

  const dateLabel = new Date(`${expenseDate}T00:00:00`).toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const cleanName = (m: ParticipantOption) => (m.userId === actorUserId ? "You" : m.displayName.replace(/ \(You\)$/, ""));
  const firstName = (m: ParticipantOption) => cleanName(m).split(" ")[0]!;
  const toNum = (v: string | undefined) => Number.parseFloat(v ?? "") || 0;
  const toC = (v: string | undefined) => Math.round(toNum(v) * 100);

  // What each included person owes under the current method (cents, unrounded for equal/percent/shares).
  const owedById = React.useMemo(() => {
    const owed = new Map<string, number>();
    const ids = selectedIds;
    if (amountCents <= 0 && splitMethod !== "exact" && splitMethod !== "itemized") return owed;
    if (splitMethod === "equal") ids.forEach((id) => owed.set(id, amountCents / Math.max(1, ids.length)));
    else if (splitMethod === "exact") ids.forEach((id) => owed.set(id, toC(exactMap[id])));
    else if (splitMethod === "percentage") ids.forEach((id) => owed.set(id, (amountCents * toNum(pctMap[id])) / 100));
    else if (splitMethod === "shares") {
      const total = ids.reduce((a, id) => a + toNum(sharesMap[id] ?? "1"), 0) || 1;
      ids.forEach((id) => owed.set(id, (amountCents * toNum(sharesMap[id] ?? "1")) / total));
    } else ids.forEach((id) => owed.set(id, (itemMap[id] ?? []).reduce((a, it) => a + toC(it.amount), 0)));
    return owed;
  }, [amountCents, selectedIds, splitMethod, exactMap, pctMap, sharesMap, itemMap]);

  // Live "who gets back / owes what" from the current inputs.
  const preview = React.useMemo(() => {
    if (amountCents <= 0 || !splitSummary.valid) return [];
    const paid = new Map<string, number>();
    if (multiPay) Object.entries(payMap).forEach(([id, v]) => paid.set(id, toC(v)));
    else paid.set(paidByUserId, amountCents);
    const everyone = new Set([...owedById.keys(), ...paid.keys()]);
    return [...everyone]
      .map((userId) => {
        const m = availableMembers.find((x) => x.userId === userId);
        return {
          userId,
          name: m ? cleanName(m) : "Someone",
          net: Math.round((paid.get(userId) ?? 0) - (owedById.get(userId) ?? 0)),
        };
      })
      .filter((p) => p.net !== 0)
      .sort((a, b) => (a.userId === actorUserId ? -1 : b.userId === actorUserId ? 1 : b.net - a.net));
  }, [amountCents, splitSummary.valid, owedById, multiPay, payMap, paidByUserId, availableMembers, actorUserId]);
  const myNet = preview.find((p) => p.userId === actorUserId)?.net ?? 0;

  const paidSumCents = Object.values(payMap).reduce((a, v) => a + toC(v), 0);

  // Progress for methods that must add up: assigned vs target.
  const progress = (() => {
    if (splitMethod === "exact" || splitMethod === "itemized") {
      const done = [...owedById.values()].reduce((a, b) => a + b, 0);
      return { done, target: amountCents, unit: "money" as const };
    }
    if (splitMethod === "percentage") {
      const done = selectedIds.reduce((a, id) => a + Math.round(toNum(pctMap[id]) * 100), 0);
      return { done, target: 10000, unit: "pct" as const };
    }
    return null;
  })();
  const fmtProgress = (v: number, unit: "money" | "pct") =>
    unit === "money" ? formatCents(v, currency) : `${(v / 100).toFixed(v % 100 === 0 ? 0 : 2)}%`;

  /** Share whatever is unassigned evenly between people left blank (or everyone if none are blank). */
  const splitRestEvenly = () => {
    if (!progress) return;
    const left = progress.target - progress.done;
    if (left <= 0 || selectedIds.length === 0) return;
    const map = splitMethod === "percentage" ? pctMap : exactMap;
    const blank = selectedIds.filter((id) => toNum(map[id]) === 0);
    const who = blank.length ? blank : selectedIds;
    const each = Math.floor(left / who.length);
    let extra = left - each * who.length;
    const next = { ...map };
    for (const id of who) {
      const add = each + (extra > 0 ? 1 : 0);
      if (extra > 0) extra--;
      next[id] = ((Math.round(toNum(map[id]) * 100) + add) / 100).toFixed(2);
    }
    if (splitMethod === "percentage") setPctMap(next);
    else setExactMap(next);
  };

  const METHOD_TABS: Array<{ id: SplitMethod; label: string; hint: string }> = [
    { id: "equal", label: "Equally", hint: "Everyone ticked pays the same" },
    { id: "exact", label: "Amounts", hint: "Type what each person owes" },
    { id: "percentage", label: "Percent", hint: "Each person's share as a %" },
    { id: "shares", label: "Shares", hint: "e.g. 2 shares for a couple, 1 for a single" },
    { id: "itemized", label: "Items", hint: "List what each person had" },
  ];
  const SECTION = "border-t border-[var(--sw-line)] px-4 py-3";
  const LABEL = "mb-2 flex items-center justify-between text-[12px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";
  const SMALL_INPUT =
    "w-20 rounded-[4px] border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-2 py-1 text-right text-[14px] tabular-nums outline-none focus:border-[var(--sw-teal)]";

  return (
    <SwModal
      open={open}
      onClose={onClose}
      title={editExpense ? "Edit expense" : copyExpense ? "Add again" : "Add an expense"}
      width={480}
      formId="add-expense-form"
      footer={
        <>
          <span className="mr-auto self-center text-[14px]" aria-live="polite">
            {amountCents > 0 && splitSummary.valid ? (
              myNet > 0 ? (
                <>
                  You get back <strong className="text-[var(--sw-pos)]">{formatCents(myNet, currency)}</strong>
                </>
              ) : myNet < 0 ? (
                <>
                  You owe <strong className="text-[var(--sw-neg)]">{formatCents(-myNet, currency)}</strong>
                </>
              ) : (
                <span className="text-[var(--sw-muted)]">No change for you</span>
              )
            ) : null}
          </span>
          <button type="button" onClick={onClose} className={cn(SW_BTN, SW_BTN_GREY)}>
            Cancel
          </button>
          <button type="submit" form="add-expense-form" disabled={submitting} className={cn(SW_BTN, SW_BTN_TEAL)}>
            {submitting ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <form id="add-expense-form" onSubmit={handleSubmit}>
        {/* With you and: — chips + type-ahead over groups and people */}
        <div className="relative border-b border-[var(--sw-line)] px-4 py-2.5 text-[14px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span>
              With <strong>you</strong> and:
            </span>
            {selectedGroup && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--sw-line-strong)] bg-[var(--sw-bg-2)] py-0.5 pl-2 pr-1 text-[14px]">
                All of {selectedGroup.name}
                <button type="button" onClick={() => setGroupId("")} aria-label="Remove group" className="rounded-full px-1 text-[var(--sw-muted)] hover:text-[var(--sw-fg)]">
                  ×
                </button>
              </span>
            )}
            {!selectedGroup &&
              pickedPeople.map((p) => (
                <span key={p.userId} className="inline-flex items-center gap-1 rounded-full border border-[var(--sw-line-strong)] bg-[var(--sw-bg-2)] py-0.5 pl-0.5 pr-1 text-[14px]">
                  <SwAvatar name={p.displayName} color={p.avatarColor} size={18} />
                  {p.displayName}
                  <button
                    type="button"
                    onClick={() => setPickedPeople((prev) => prev.filter((x) => x.userId !== p.userId))}
                    aria-label={`Remove ${p.displayName}`}
                    className="rounded-full px-1 text-[var(--sw-muted)] hover:text-[var(--sw-fg)]"
                  >
                    ×
                  </button>
                </span>
              ))}
            {!selectedGroup && (
              <input
                type="text"
                value={withQuery}
                onChange={(e) => setWithQuery(e.target.value)}
                onFocus={() => setWithFocus(true)}
                onBlur={() => setTimeout(() => setWithFocus(false), 150)}
                placeholder={pickedPeople.length ? "" : "Enter names or a group"}
                className="min-w-[120px] flex-1 border-0 bg-transparent py-0.5 text-[14px] outline-none placeholder:text-[var(--sw-muted)]"
              />
            )}
          </div>
          <AnimatePresence>
            {withFocus && !selectedGroup && (
              <motion.ul
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.12 }}
                className="absolute inset-x-4 top-full z-30 max-h-64 overflow-y-auto rounded-[4px] border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] py-1 shadow-[0_5px_10px_rgba(0,0,0,0.2)]"
              >
                {(() => {
                  const q = withQuery.trim().toLowerCase();
                  const gs = groups.filter((g) => !q || g.name.toLowerCase().includes(q));
                  const ps = allParticipants.filter(
                    (p) =>
                      p.userId !== actorUserId &&
                      !pickedPeople.some((x) => x.userId === p.userId) &&
                      (!q || p.displayName.toLowerCase().includes(q)),
                  );
                  if (!gs.length && !ps.length)
                    return <li className="px-3 py-2 text-[14px] text-[var(--sw-muted)]">No matches</li>;
                  return (
                    <>
                      {gs.map((g) => (
                        <li key={g.id}>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              setGroupId(g.id);
                              setCurrency(g.defaultCurrency);
                              setPickedPeople([]);
                              setWithQuery("");
                              setWithFocus(false);
                            }}
                            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[14px] hover:bg-[var(--sw-teal)] hover:text-white"
                          >
                            <span className="text-[16px]">👥</span> All of {g.name}
                          </button>
                        </li>
                      ))}
                      {ps.map((p) => (
                        <li key={p.userId}>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              setPickedPeople((prev) => [...prev, p]);
                              setWithQuery("");
                            }}
                            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[14px] hover:bg-[var(--sw-teal)] hover:text-white"
                          >
                            <SwAvatar name={p.displayName} color={p.avatarColor} size={22} /> {p.displayName}
                          </button>
                        </li>
                      ))}
                    </>
                  );
                })()}
              </motion.ul>
            )}
          </AnimatePresence>
        </div>

        {/* Category tile + description + amount */}
        <div className="relative flex gap-4 px-6 pb-2 pt-5">
          <button
            type="button"
            onClick={() => setShowCategories((v) => !v)}
            title="Choose a category"
            className="flex h-[74px] w-[74px] shrink-0 items-center justify-center rounded-[4px] border border-[var(--sw-line)] bg-[var(--sw-bg-2)] text-[38px] shadow-[inset_0_-2px_0_rgba(0,0,0,0.06)] transition-colors hover:bg-[var(--sw-bg-3)]"
          >
            {CATEGORY_META[category].emoji}
          </button>
          <div className="min-w-0 flex-1 space-y-2">
            <input
              type="text"
              ref={descRef}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                if (!categoryTouched) setCategory(guessCategory(e.target.value));
              }}
              placeholder="Enter a description"
              className={cn(SW_INPUT, "text-[16px]")}
            />
            <div className="flex items-baseline gap-1">
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="appearance-none border-0 bg-transparent text-[24px] text-[var(--sw-muted)] outline-none"
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.symbol}
                  </option>
                ))}
              </select>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                ref={amountRef}
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="0.00"
                aria-label="Amount"
                className={cn(SW_INPUT, "text-[30px] font-bold tabular-nums")}
              />
            </div>
          </div>

          <AnimatePresence>
            {showCategories && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.15 }}
                className="absolute left-4 top-[100px] z-20 w-[260px] rounded-[4px] border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] p-1 shadow-[0_5px_10px_rgba(0,0,0,0.2)]"
              >
                {(Object.keys(CATEGORY_META) as SplitExpenseCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setCategory(cat);
                      setCategoryTouched(true);
                      setShowCategories(false);
                    }}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-[3px] px-2.5 py-1.5 text-left text-[14px] hover:bg-[var(--sw-teal)] hover:text-white",
                      category === cat && "font-bold",
                    )}
                  >
                    <span className="text-[20px]">{CATEGORY_META[cat].emoji}</span>
                    {CATEGORY_META[cat].label}
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* ── Paid by ───────────────────────────────────────────── */}
        <div className={SECTION}>
          <p className={LABEL}>
            <span>Paid by</span>
            {multiPay && amountCents > 0 && (
              <span className={cn("normal-case tracking-normal", paidSumCents === amountCents ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]")}>
                {formatCents(paidSumCents, currency)} of {formatCents(amountCents, currency)}
              </span>
            )}
          </p>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="radiogroup" aria-label="Who paid">
            {availableMembers.map((m) => {
              const on = !multiPay && paidByUserId === m.userId;
              return (
                <button
                  key={m.userId}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    setMultiPay(false);
                    setPaidByUserId(m.userId);
                  }}
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 rounded-full border py-1 pl-1 pr-3 text-[14px] transition-colors",
                    on
                      ? "border-[var(--sw-teal)] bg-[var(--sw-tint)] font-bold text-[var(--sw-pos)]"
                      : "border-[var(--sw-line-strong)] bg-[var(--sw-bg)] hover:bg-[var(--sw-bg-2)]",
                  )}
                >
                  <SwAvatar name={cleanName(m)} color={m.avatarColor} size={24} />
                  {firstName(m)}
                </button>
              );
            })}
            {availableMembers.length > 1 && (
              <button
                type="button"
                role="radio"
                aria-checked={multiPay}
                onClick={() => setMultiPay(true)}
                className={cn(
                  "shrink-0 rounded-full border px-3 py-1 text-[14px] transition-colors",
                  multiPay
                    ? "border-[var(--sw-teal)] bg-[var(--sw-tint)] font-bold text-[var(--sw-pos)]"
                    : "border-dashed border-[var(--sw-line-strong)] hover:bg-[var(--sw-bg-2)]",
                )}
              >
                Several people
              </button>
            )}
          </div>
          <AnimatePresence initial={false}>
            {multiPay && (
              <motion.ul
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="mt-2 space-y-1.5 overflow-hidden"
              >
                {availableMembers.map((m) => (
                  <li key={m.userId} className="flex items-center gap-2 text-[14px]">
                    <SwAvatar name={cleanName(m)} color={m.avatarColor} size={24} />
                    <span className="min-w-0 flex-1 truncate">{cleanName(m)} paid</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      aria-label={`${cleanName(m)} paid`}
                      value={payMap[m.userId] ?? ""}
                      onChange={(e) => setPayMap((p) => ({ ...p, [m.userId]: e.target.value }))}
                      className={SMALL_INPUT}
                    />
                  </li>
                ))}
              </motion.ul>
            )}
          </AnimatePresence>
        </div>

        {/* ── Split ─────────────────────────────────────────────── */}
        <div className={SECTION}>
          <p className={LABEL}>
            <span>Split</span>
            {splitMethod === "equal" && availableMembers.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(
                    selectedIds.length === availableMembers.length
                      ? [paidByUserId]
                      : availableMembers.map((m) => m.userId),
                  )
                }
                className="normal-case tracking-normal text-[var(--sw-link)] hover:underline"
              >
                {selectedIds.length === availableMembers.length ? "Only the payer" : "Everyone"}
              </button>
            )}
          </p>
          <div
            role="tablist"
            aria-label="How to split"
            className="grid grid-cols-5 gap-1 rounded-[8px] bg-[var(--sw-bg-3)] p-1"
          >
            {METHOD_TABS.map((t) => {
              const on = splitMethod === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  title={t.hint}
                  onClick={() => setSplitMethod(t.id)}
                  className={cn(
                    "relative rounded-[6px] py-1.5 text-[12px] font-bold transition-colors sm:text-[14px]",
                    on ? "text-[var(--sw-fg)]" : "text-[var(--sw-muted)] hover:text-[var(--sw-fg)]",
                  )}
                >
                  {on && (
                    <motion.span
                      layoutId="splitTab"
                      transition={{ type: "spring", stiffness: 500, damping: 38 }}
                      className="absolute inset-0 rounded-[6px] bg-[var(--sw-bg)] shadow-[0_1px_2px_rgba(0,0,0,0.12)]"
                    />
                  )}
                  <span className="relative">{t.label}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[12px] text-[var(--sw-muted)]">
            {METHOD_TABS.find((t) => t.id === splitMethod)?.hint}
          </p>

          <ul className="mt-2 divide-y divide-[var(--sw-line)]">
            {availableMembers.map((m) => {
              const included = selectedIds.includes(m.userId);
              const owed = owedById.get(m.userId) ?? 0;
              return (
                <li key={m.userId} className={cn("py-2", !included && splitMethod === "equal" && "opacity-60")}>
                  <div className="flex items-center gap-2.5 text-[14px]">
                    {splitMethod === "equal" ? (
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={included}
                          onChange={() => toggleParticipant(m.userId)}
                          className="h-4 w-4 accent-[var(--sw-teal)]"
                        />
                        <SwAvatar name={cleanName(m)} color={m.avatarColor} size={28} />
                        <span className="truncate">{cleanName(m)}</span>
                      </label>
                    ) : (
                      <span className="flex min-w-0 flex-1 items-center gap-2.5">
                        <SwAvatar name={cleanName(m)} color={m.avatarColor} size={28} />
                        <span className="truncate">{cleanName(m)}</span>
                      </span>
                    )}

                    {splitMethod === "exact" && (
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        aria-label={`${cleanName(m)} owes`}
                        value={exactMap[m.userId] ?? ""}
                        onChange={(e) => setExactMap((p) => ({ ...p, [m.userId]: e.target.value }))}
                        className={SMALL_INPUT}
                      />
                    )}
                    {splitMethod === "percentage" && (
                      <span className="flex items-center gap-1">
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          max="100"
                          placeholder="0"
                          aria-label={`${cleanName(m)} percent`}
                          value={pctMap[m.userId] ?? ""}
                          onChange={(e) => setPctMap((p) => ({ ...p, [m.userId]: e.target.value }))}
                          className={cn(SMALL_INPUT, "w-16")}
                        />
                        <span className="text-[var(--sw-muted)]">%</span>
                      </span>
                    )}
                    {splitMethod === "shares" && (
                      <span className="flex items-center rounded-full border border-[var(--sw-line-strong)]">
                        <button
                          type="button"
                          aria-label={`Fewer shares for ${cleanName(m)}`}
                          onClick={() =>
                            setSharesMap((p) => ({ ...p, [m.userId]: String(Math.max(0, toNum(p[m.userId] ?? "1") - 1)) }))
                          }
                          className="h-7 w-7 rounded-l-full text-[16px] hover:bg-[var(--sw-bg-2)]"
                        >
                          −
                        </button>
                        <span className="w-7 text-center font-bold tabular-nums">{toNum(sharesMap[m.userId] ?? "1")}</span>
                        <button
                          type="button"
                          aria-label={`More shares for ${cleanName(m)}`}
                          onClick={() => setSharesMap((p) => ({ ...p, [m.userId]: String(toNum(p[m.userId] ?? "1") + 1) }))}
                          className="h-7 w-7 rounded-r-full text-[16px] hover:bg-[var(--sw-bg-2)]"
                        >
                          +
                        </button>
                      </span>
                    )}

                    <span
                      className={cn(
                        "w-20 shrink-0 text-right tabular-nums",
                        owed > 0 ? "font-bold" : "text-[var(--sw-muted)]",
                      )}
                    >
                      {splitMethod === "exact" ? "" : formatCents(Math.round(owed), currency)}
                    </span>
                  </div>

                  {splitMethod === "itemized" && (
                    <div className="mt-1.5 space-y-1 pl-10">
                      {(itemMap[m.userId] ?? []).map((item, idx) => (
                        <div key={idx} className="flex gap-1.5">
                          <input
                            type="text"
                            placeholder="What they had"
                            value={item.label}
                            onChange={(e) =>
                              setItemMap((prev) => {
                                const copy = [...(prev[m.userId] ?? [])];
                                copy[idx] = { ...copy[idx]!, label: e.target.value };
                                return { ...prev, [m.userId]: copy };
                              })
                            }
                            className="min-w-0 flex-1 rounded-[4px] border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-2 py-1 text-[14px] outline-none focus:border-[var(--sw-teal)]"
                          />
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            placeholder="0.00"
                            value={item.amount}
                            onChange={(e) =>
                              setItemMap((prev) => {
                                const copy = [...(prev[m.userId] ?? [])];
                                copy[idx] = { ...copy[idx]!, amount: e.target.value };
                                return { ...prev, [m.userId]: copy };
                              })
                            }
                            className={SMALL_INPUT}
                          />
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          setItemMap((prev) => ({
                            ...prev,
                            [m.userId]: [...(prev[m.userId] ?? []), { label: "", amount: "" }],
                          }))
                        }
                        className="inline-flex items-center gap-1 text-[12px] text-[var(--sw-link)] hover:underline"
                      >
                        <Plus className="h-3 w-3" /> Add an item
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {progress && progress.target > 0 && (
            <div className="mt-2">
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--sw-bg-3)]" aria-hidden>
                <motion.div
                  className={cn(
                    "h-full rounded-full",
                    progress.done === progress.target
                      ? "bg-[var(--sw-teal)]"
                      : progress.done > progress.target
                        ? "bg-[var(--sw-orange)]"
                        : "bg-[var(--sw-pos)]",
                  )}
                  animate={{ width: `${Math.min(100, (progress.done / progress.target) * 100)}%` }}
                  transition={{ duration: 0.2 }}
                />
              </div>
              <div className="mt-1 flex items-center justify-between text-[12px]">
                <span
                  className={cn(
                    progress.done === progress.target
                      ? "text-[var(--sw-pos)]"
                      : progress.done > progress.target
                        ? "text-[var(--sw-neg)]"
                        : "text-[var(--sw-muted)]",
                  )}
                >
                  {progress.done === progress.target
                    ? "✓ All assigned"
                    : progress.done > progress.target
                      ? `${fmtProgress(progress.done - progress.target, progress.unit)} too much`
                      : `${fmtProgress(progress.done, progress.unit)} of ${fmtProgress(progress.target, progress.unit)} · ${fmtProgress(progress.target - progress.done, progress.unit)} left`}
                </span>
                {progress.done < progress.target && splitMethod !== "itemized" && (
                  <button type="button" onClick={splitRestEvenly} className="font-bold text-[var(--sw-link)] hover:underline">
                    Split the rest evenly
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ── Result ────────────────────────────────────────────── */}
        {preview.length > 0 && (
          <div className={SECTION} aria-live="polite">
            <p className={LABEL}>
              <span>Result</span>
            </p>
            <ul className="space-y-1 text-[14px]">
              {preview.map((p) => (
                <li key={p.userId} className="flex justify-between gap-3">
                  <span className="truncate">
                    {p.name} {p.net > 0 ? "get" + (p.userId === actorUserId ? "" : "s") + " back" : p.userId === actorUserId ? "owe" : "owes"}
                  </span>
                  <span className={cn("font-bold tabular-nums", p.net > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]")}>
                    {formatCents(Math.abs(p.net), currency)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Date / notes / repeat pills */}
        <div className="flex flex-wrap justify-center gap-2 border-t border-[var(--sw-line)] px-4 pb-4 pt-3">
          <label className={cn(SW_BTN, SW_BTN_GREY, "relative cursor-pointer gap-1.5 rounded-full text-[14px]")}>
            <Calendar className="h-3.5 w-3.5 text-[var(--sw-muted)]" />
            {dateLabel}
            <input
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            className={cn(SW_BTN, SW_BTN_GREY, "gap-1.5 rounded-full text-[14px]")}
          >
            <NotebookPen className="h-3.5 w-3.5 text-[var(--sw-muted)]" />
            {receiptUrl ? "Notes & receipt" : "Add notes"}
          </button>
          <button
            type="button"
            onClick={() => setIsRecurring((v) => !v)}
            className={cn(
              SW_BTN,
              isRecurring ? SW_BTN_TEAL : SW_BTN_GREY,
              "gap-1.5 rounded-full text-[14px]",
            )}
          >
            <Repeat className="h-3.5 w-3.5" />
            {isRecurring ? `Repeats ${cadence}` : "Does not repeat"}
          </button>
        </div>

        <AnimatePresence initial={false}>
          {(showMore || isRecurring) && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="overflow-hidden"
            >
              <div className="space-y-2 border-t border-[var(--sw-line)] bg-[var(--sw-bg-2)] px-4 py-3">
                {isRecurring && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[14px]">
                    <span className="text-[var(--sw-muted)]">Repeat:</span>
                    {(["weekly", "biweekly", "monthly", "yearly"] as RecurringCadence[]).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setCadence(c)}
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 capitalize",
                          cadence === c
                            ? "border-[var(--sw-teal)] bg-[var(--sw-teal)] text-white"
                            : "border-[var(--sw-line-strong)] bg-[var(--sw-bg)]",
                        )}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                )}
                {showMore && (
                  <>
                    <textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Add notes"
                      rows={3}
                      className="w-full rounded-[3px] border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-2 py-1.5 text-[14px] outline-none focus:border-[var(--sw-teal)]"
                    />
                    <input
                      type="url"
                      value={receiptUrl}
                      onChange={(e) => setReceiptUrl(e.target.value)}
                      placeholder="Receipt link (https://…)"
                      className="w-full rounded-[3px] border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-2 py-1.5 text-[14px] outline-none focus:border-[var(--sw-teal)]"
                    />
                  </>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {error && (
          <p role="alert" className="mx-4 mb-3 rounded-[4px] border border-[var(--sw-err-line)] bg-[var(--sw-err-bg)] px-3 py-2 text-[14px] text-[var(--sw-err-fg)]">
            {error}
          </p>
        )}
        <button type="submit" hidden aria-hidden />
      </form>
    </SwModal>
  );
}

// ── Smart defaults ────────────────────────────────────────────────────────

const LAST_ADD_KEY = "opensplit.lastAdd";

function readLastAdd(): { groupId?: string | null; currency?: string } {
  try {
    return JSON.parse(window.localStorage.getItem(LAST_ADD_KEY) ?? "{}") as { groupId?: string | null; currency?: string };
  } catch {
    return {};
  }
}

function writeLastAdd(v: { groupId: string | null; currency: string }) {
  try {
    window.localStorage.setItem(LAST_ADD_KEY, JSON.stringify(v));
  } catch {
    // storage blocked (private mode) — defaults just won't persist
  }
}

const CATEGORY_WORDS: Array<[SplitExpenseCategory, RegExp]> = [
  ["groceries", /grocer|supermarket|vegetable|fruit|milk|bigbasket|blinkit|zepto|instamart|costco|walmart|aldi/i],
  ["food", /food|dinner|lunch|breakfast|brunch|restaurant|cafe|coffee|pizza|burger|swiggy|zomato|snack|drinks?|bar\b|beer/i],
  ["transport", /uber|ola|lyft|taxi|cab|auto|metro|train|bus|flight|fuel|petrol|diesel|gas\b|parking|toll|rapido/i],
  ["lodging", /hotel|airbnb|hostel|stay|resort|booking|room/i],
  ["utilities", /rent|electric|power|water|wifi|internet|broadband|phone|mobile|bill|gas bill|maintenance/i],
  ["entertainment", /movie|cinema|netflix|spotify|concert|game|tickets?|party|club|show/i],
];

function guessCategory(description: string): SplitExpenseCategory {
  for (const [cat, re] of CATEGORY_WORDS) if (re.test(description)) return cat;
  return "general";
}
