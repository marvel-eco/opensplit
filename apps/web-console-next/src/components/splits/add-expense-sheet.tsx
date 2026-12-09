"use client";

import * as React from "react";
import { ReceiptViewer } from "./receipt-viewer";
import { AnimatePresence, motion } from "framer-motion";
import { computeItemized, newKey, type BillAdjustment, type BillItem } from "@/lib/itemized";
import { ScanSheet, type ReceiptChoice, type ScanResult, type TripChoice } from "./scan-sheet";
import { Calendar, Camera, Check, Columns3, ListChecks, Loader2, NotebookPen, PartyPopper, Plus, Repeat, Save, Trash2, Users, X } from "lucide-react";
import { ItemizedEditor } from "./itemized-editor";
import { SwAvatar } from "./sw-ui";
import { ROUND_BTN } from "./kit";
import type {
  SplitEvent,
  CreateSplitExpenseRequest,
  RecurringCadence,
  SplitDraftState,
  SplitExpenseCategory,
  SplitExpense,
  SplitGroup,
  SplitMethod,
  SplitParticipantInput,
} from "@saas/contracts/splits";
import { CATEGORY_META, CURRENCIES, formatCents, resolveDefaultCurrency } from "@/lib/splits-format";
import { evalAmount, sanitizeAmountInput } from "@/lib/amount-expr";
import { cn } from "@/lib/cn";
import { useVisualViewport } from "@/lib/use-visual-viewport";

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
  /** Delete the expense being edited (shown only while editing). */
  onDelete?: (expenseId: string) => Promise<void>;
  onSubmit: (
    payload: CreateSplitExpenseRequest,
    recurring?: { cadence: RecurringCadence; nextRunDate: string } | null,
    /** The saved bill (scanned receipt) this expense came from, to link to it. */
    billId?: string | null,
  ) => Promise<void>;
  /** AI scanning: read a photo, and keep scans as bills. */
  scanApi?: {
    scan: (image: string, mediaType: "image/jpeg", hint: "receipt" | "odometer" | null) => Promise<ScanResult>;
    saveBill: (result: ScanResult, imageDataUrl: string) => Promise<string>;
    onSavedForLater: () => void;
  };
  /** Open pre-filled from a bill saved earlier (Account → Bills). */
  startBill?: { id: string; scan: ScanResult; imageDataUrl: string | null } | null;
  /** The receipt photo already on the expense being edited, if any. */
  editReceiptImage?: string | null;
  /** Open straight into the scanner. */
  startWithScan?: boolean;
  /** A photo shared from another app, scanned as soon as the sheet opens. */
  sharedFile?: File | null;
  /** Events of the open group; the Event chip shows for that group only. */
  events?: SplitEvent[];
  /** Pre-pick this event (adding from an event page). */
  defaultEventId?: string | null;
  /** Make a new event in a group and return it. */
  onCreateEvent?: (groupId: string, name: string) => Promise<SplitEvent>;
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
  onDelete,
  onSubmit,
  scanApi,
  startBill = null,
  editReceiptImage = null,
  startWithScan = false,
  sharedFile = null,
  events = [],
  defaultEventId = null,
  onCreateEvent,
}: AddExpenseSheetProps) {
  const prefillRef = React.useRef<SplitExpense | null>(null);
  // Re-create an edited expense's split: if an Open split draft exists, restore all split options
  // (including itemized cards even when another method like Equal is currently active).
  const applyPrefillSplit = (e: SplitExpense) => {
    const draft = e.draftState ?? null;
    if (draft) {
      setSelectedIds(draft.selectedIds.length ? draft.selectedIds : e.shares.map((sh) => sh.userId));
      setUiMethod(draft.uiMethod);
      setSplitMethod(draft.uiMethod === "items" || draft.uiMethod === "adjust" ? "exact" : draft.uiMethod);
      setExactMap(draft.exactMap ?? {});
      setPctMap(draft.pctMap ?? {});
      setSharesMap(draft.sharesMap ?? {});
      setAdjMap(draft.adjMap ?? {});
      setBillItems(draft.billItems ?? []);
      setBillAdjs(draft.billAdjs ?? []);
      return;
    }
    setSelectedIds(e.shares.map((sh) => sh.userId));
    const owed = e.shares.map((sh) => sh.owedCents);
    const isEqual = owed.length > 0 && Math.max(...owed) - Math.min(...owed) <= 1;
    setSplitMethod(isEqual ? "equal" : "exact");
    setUiMethod(isEqual ? "equal" : "exact");
    setAdjMap({});
    setExactMap(Object.fromEntries(e.shares.map((sh) => [sh.userId, (sh.owedCents / 100).toFixed(2)])));
  };
  const [groupId, setGroupId] = React.useState<string>(defaultGroupId ?? "");
  const [eventId, setEventId] = React.useState<string>(defaultEventId ?? "");
  const [newEventName, setNewEventName] = React.useState("");
  const [creatingEvent, setCreatingEvent] = React.useState(false);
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
  // Which header button is in flight: "open" = Save (open split), "final" = ✓.
  // Both disable while either runs; only the tapped one spins.
  const [pendingAction, setPendingAction] = React.useState<null | "open" | "final">(null);
  const submitting = pendingAction !== null;
  // Delete asks once: first tap arms it, second tap deletes.
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  React.useEffect(() => {
    if (!open) setConfirmDelete(false);
  }, [open]);
  const [error, setError] = React.useState<string | null>(null);

  const selectedGroup = React.useMemo(
    () => groups.find((g) => g.id === groupId) ?? null,
    [groups, groupId],
  );
  const [madeEvents, setMadeEvents] = React.useState<SplitEvent[]>([]);
  const groupEvents = React.useMemo(() => {
    const seen = new Set<string>();
    return [...madeEvents, ...events].filter((ev) => ev.groupId === groupId && !seen.has(ev.id) && seen.add(ev.id));
  }, [events, madeEvents, groupId]);
  const pickedEvent = groupEvents.find((ev) => ev.id === eventId) ?? null;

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
      setEventId(e.eventId ?? (editExpense ? "" : (defaultEventId ?? "")));
      setNewEventName("");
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
    setEventId(defaultEventId ?? "");
    setNewEventName("");
    // The open group; outside a group it starts as a personal expense (just you).
    const last = readLastAdd();
    const targetGroupId = defaultGroupId ?? "";
    setGroupId(targetGroupId);
    const grp = groups.find((g) => g.id === targetGroupId);
    if (grp) setCurrency(grp.defaultCurrency);
    else {
      // No group: the default currency from Account, else the one you used last.
      let preferred: string | null = null;
      try {
        preferred = window.localStorage.getItem("opensplit.defaultCurrency");
      } catch {
        // storage blocked
      }
      setCurrency(preferred ? resolveDefaultCurrency(preferred) : (last.currency ?? resolveDefaultCurrency(null)));
    }
    setPaidByUserId(actorUserId);
    setCategory("general");
    setDescription("");
    setAmountStr("");
    setNotes("");
    setReceiptUrl("");
    setMultiPay(false);
    setPayMap({});
    setSplitMethod("equal");
    setUiMethod("equal");
    setAdjMap({});
    setBillItems([]);
    setBillAdjs([]);
    setScanNote(null);
    if (!startBill) setBillId(null);
    setAttachedImage(null);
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

  // The amount field takes sums ("450+80", "1200÷3"); the money is what they come to.
  const amountValue = React.useMemo(() => evalAmount(amountStr), [amountStr]);
  const amountCents = amountValue.cents;
  const [amountFocused, setAmountFocused] = React.useState(false);
  // The operator keys leave a moment after the field does, so the tap that took
  // focus away lands on what was under the finger, not on whatever slides up.
  const amountBlurTimer = React.useRef<number | null>(null);
  React.useEffect(() => () => void (amountBlurTimer.current && window.clearTimeout(amountBlurTimer.current)), []);
  const typeAmountOp = (op: string) => {
    setAmountStr((v) => sanitizeAmountInput(v + op));
    amountRef.current?.focus();
  };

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

  const submitExpense = async (saveAsOpen: boolean) => {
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
    if (!saveAsOpen && uiMethod === "items" && itemized.problems > 0) {
      setError(`${itemized.problems} item${itemized.problems === 1 ? " isn't" : "s aren't"} fully assigned yet — open Split options to finish.`);
      return;
    }
    if (!saveAsOpen && !splitSummary.valid) {
      setError(splitSummary.label);
      return;
    }

    const effectiveMethod: SplitMethod = saveAsOpen && uiMethod === "items" ? "exact" : splitMethod;
    const participants: SplitParticipantInput[] = selectedIds.map((uid) => {
      if (saveAsOpen && uiMethod === "items") {
        return {
          userId: uid,
          exactCents: itemized.owed.get(uid) ?? 0,
        };
      }
      if (effectiveMethod === "exact") {
        return {
          userId: uid,
          exactCents: Math.round((Number.parseFloat(exactMap[uid] ?? "0") || 0) * 100),
        };
      }
      if (effectiveMethod === "percentage") {
        return {
          userId: uid,
          percentage: Number.parseFloat(pctMap[uid] ?? "0") || 0,
        };
      }
      if (effectiveMethod === "shares") {
        return {
          userId: uid,
          shares: Number.parseFloat(sharesMap[uid] ?? "1") || 1,
        };
      }
      if (effectiveMethod === "itemized") {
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

    const draftState: SplitDraftState | null = saveAsOpen
      ? {
          uiMethod,
          selectedIds,
          exactMap,
          pctMap,
          sharesMap,
          adjMap,
          billItems,
          billAdjs,
        }
      : null;

    const payload: CreateSplitExpenseRequest = {
      groupId: groupId || null,
      description: description.trim(),
      category,
      currency,
      amountCents,
      splitMethod: effectiveMethod,
      paidByUserId: payersPayload
        ? [...payersPayload].sort((a, b) => b.paidCents - a.paidCents)[0]!.userId
        : paidByUserId,
      ...(payersPayload ? { payers: payersPayload } : {}),
      receiptUrl: trimmedReceipt || null,
      participants,
      expenseDate,
      notes: notes.trim() || null,
      eventId: groupId && groupEvents.some((ev) => ev.id === eventId) ? eventId : null,
      status: saveAsOpen ? "open" : "finalized",
      draftState,
    };

    setPendingAction(saveAsOpen ? "open" : "final");
    setError(null);
    try {
      await onSubmit(payload, isRecurring ? { cadence, nextRunDate: expenseDate } : null, billId);
      setBillId(null);
      if (!editExpense) writeLastAdd({ groupId: groupId || null, currency });
      setDescription("");
      setAmountStr("");
      setNotes("");
      setIsRecurring(false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save expense");
    } finally {
      setPendingAction(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitExpense(false);
  };


  const [showCategories, setShowCategories] = React.useState(false);
  const [view, setView] = React.useState<"main" | "payer" | "split" | "group" | "event" | "more">("main");
  // "+/-" (adjustments) is a UI method: equal shares plus per-person extras, saved as exact amounts.
  const [uiMethod, setUiMethod] = React.useState<"equal" | "exact" | "percentage" | "shares" | "adjust" | "items">("equal");
  // Item cards stay here when you switch to another method, so switching back keeps them.
  const [billItems, setBillItems] = React.useState<BillItem[]>([]);
  const [billAdjs, setBillAdjs] = React.useState<BillAdjustment[]>([]);
  const [scanOpen, setScanOpen] = React.useState(false);
  const [billId, setBillId] = React.useState<string | null>(null);
  /** The receipt photo going with this expense, shown on the camera button. */
  const [attachedImage, setAttachedImage] = React.useState<string | null>(null);
  const [scanNote, setScanNote] = React.useState<string | null>(null);
  const [adjMap, setAdjMap] = React.useState<Record<string, string>>({});
  type Snap = {
    splitMethod: SplitMethod;
    uiMethod: typeof uiMethod;
    selectedIds: string[];
    exactMap: Record<string, string>;
    pctMap: Record<string, string>;
    sharesMap: Record<string, string>;
    adjMap: Record<string, string>;
    paidByUserId: string;
    multiPay: boolean;
    payMap: Record<string, string>;
    groupId: string;
    billItems: BillItem[];
    billAdjs: BillAdjustment[];
  };
  const [snapshot, setSnapshot] = React.useState<Snap | null>(null);
  const withRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (!open) {
      setShowCategories(false);
      setView("main");
    }
  }, [open]);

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

  const METHOD_INFO = {
    equal: { glyph: "=", title: "Split equally", body: "Pick who shares this. Everyone ticked owes the same amount." },
    exact: { glyph: "1.23", title: "Split by exact amounts", body: "Type exactly what each person owes." },
    percentage: { glyph: "%", title: "Split by percentages", body: "Give each person a percentage of the total." },
    shares: { glyph: "", title: "Split by shares", body: "Useful for nights stayed or family sizes: 2 shares pay twice as much as 1." },
    adjust: { glyph: "+/-", title: "Split by adjustment", body: "Add extra for anyone who had more; the rest is split equally." },
    items: { glyph: "", title: "Split by items", body: "Add each item and who had it. Tax, service and discount are spread by what each person had." },
  } as const;

  const adjTotal = availableMembers.reduce((a, m) => a + toC(adjMap[m.userId]), 0);
  const adjOver = adjTotal > amountCents;
  const adjBase = availableMembers.length ? (amountCents - adjTotal) / availableMembers.length : 0;
  // Keep exact amounts in step with adjustments while in +/- mode.
  React.useEffect(() => {
    if (uiMethod !== "adjust" || amountCents <= 0 || adjOver) return;
    const ids = availableMembers.map((m) => m.userId);
    const base = Math.floor((amountCents - adjTotal) / ids.length);
    let extra = amountCents - adjTotal - base * ids.length;
    const next: Record<string, string> = {};
    for (const id of ids) {
      const cents = base + (extra > 0 ? 1 : 0) + toC(adjMap[id]);
      if (extra > 0) extra--;
      next[id] = (cents / 100).toFixed(2);
    }
    setExactMap(next);
    setSelectedIds(ids);
  }, [uiMethod, amountCents, adjMap, availableMembers]);

  // Itemized → exact amounts (and the bill total) while in Items mode.
  const itemized = React.useMemo(() => computeItemized(billItems, billAdjs), [billItems, billAdjs]);
  React.useEffect(() => {
    if (uiMethod !== "items") return;
    const next: Record<string, string> = {};
    const ids: string[] = [];
    for (const m of availableMembers) {
      const v = itemized.owed.get(m.userId) ?? 0;
      next[m.userId] = (v / 100).toFixed(2);
      if (v > 0) ids.push(m.userId);
    }
    setExactMap(next);
    setSelectedIds(ids.length ? ids : availableMembers.map((m) => m.userId));
    if (itemized.total > 0) setAmountStr((itemized.total / 100).toFixed(2));
  }, [uiMethod, itemized, availableMembers]);

  /**
   * Switch method, carrying what people owe now into the new method:
   * amounts → exact, % of the total, shares in proportion, or base + adjustments.
   * Equal makes it equal; Items keeps its own cards. Save uses the method shown.
   */
  const chooseMethod = (m: typeof uiMethod) => {
    const owedNow = new Map([...owedById.entries()].map(([k, v]) => [k, Math.round(v)]));
    const total = amountCents;
    const ids = availableMembers.map((x) => x.userId);
    const hasOwed = total > 0 && [...owedNow.values()].some((v) => v > 0);
    setUiMethod(m);
    if (m === "items") {
      setSplitMethod("exact");
      return;
    }
    setSplitMethod(m === "adjust" ? "exact" : m);
    if (m === "equal") {
      setSelectedIds(ids);
      return;
    }
    setSelectedIds(ids);
    if (!hasOwed) return;
    if (m === "exact") {
      setExactMap(Object.fromEntries(ids.map((id) => [id, ((owedNow.get(id) ?? 0) / 100).toFixed(2)])));
    } else if (m === "percentage") {
      // Percentages to 2 dp, with any rounding pushed onto the largest share so they total 100.
      const pct = ids.map((id) => [id, Math.round(((owedNow.get(id) ?? 0) * 10000) / total)] as [string, number]);
      const drift = 10000 - pct.reduce((a, [, v]) => a + v, 0);
      if (drift !== 0 && pct.length) {
        const big = pct.reduce((best, cur) => (cur[1] > best[1] ? cur : best));
        big[1] += drift;
      }
      setPctMap(Object.fromEntries(pct.map(([id, bp]) => [id, (bp / 100).toFixed(2)])));
    } else if (m === "shares") {
      // Shares in proportion to what each owes, relative to the smallest non-zero share.
      const smallest = Math.min(...[...owedNow.values()].filter((v) => v > 0));
      setSharesMap(
        Object.fromEntries(ids.map((id) => [id, String(Math.round(((owedNow.get(id) ?? 0) / smallest) * 100) / 100)])),
      );
    } else if (m === "adjust") {
      // Everyone pays the smallest share; the rest is each person's adjustment.
      const base = Math.min(...ids.map((id) => owedNow.get(id) ?? 0));
      setAdjMap(Object.fromEntries(ids.map((id) => [id, (((owedNow.get(id) ?? 0) - base) / 100).toFixed(2)])));
    }
  };

  // ── From a scan (or a saved bill) into this expense ──────────────────
  const CATEGORY_FROM_SCAN: Record<string, SplitExpenseCategory> = {
    food: "food", groceries: "groceries", transport: "transport", travel: "lodging",
    utilities: "utilities", entertainment: "entertainment", shopping: "general", general: "general",
  };
  const applyReceipt = (c: ReceiptChoice) => {
    const r = c.receipt;
    setDescription(r.merchant ?? "Receipt");
    if (r.category && CATEGORY_FROM_SCAN[r.category]) {
      setCategory(CATEGORY_FROM_SCAN[r.category]!);
      setCategoryTouched(true);
    }
    if (r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) setExpenseDate(r.date);
    if (r.currency && CURRENCIES.some((x) => x.code === r.currency)) setCurrency(r.currency);
    const extras: BillAdjustment[] = [];
    const add = (on: boolean, kind: BillAdjustment["kind"], label: string, cents: number | null) => {
      if (on && cents) extras.push({ key: newKey("adj"), kind, label, mode: "amount", valueText: (cents / 100).toFixed(2) });
    };
    add(c.include.tax, "tax", r.taxLabel || "Tax", r.taxCents);
    add(c.include.service, "service", "Service", r.serviceCents);
    add(c.include.tip, "service", "Tip", r.tipCents);
    add(c.include.discount, "discount", "Discount", r.discountCents);
    if (c.itemized && r.items.length > 0) {
      setBillItems(
        r.items.map((it) => ({
          key: newKey("item"),
          name: it.name,
          qtyText: String(it.quantity || 1),
          unitText: it.unitCents != null ? (it.unitCents / 100).toFixed(2) : "",
          totalText: (it.totalCents / 100).toFixed(2),
          shares: {},
        })),
      );
      setBillAdjs(extras);
      chooseMethod("items");
    } else {
      const itemsSum = r.items.reduce((a, it) => a + it.totalCents, 0);
      const base = r.subtotalCents ?? (itemsSum || r.totalCents || 0);
      const extra =
        (c.include.tax ? r.taxCents ?? 0 : 0) + (c.include.service ? r.serviceCents ?? 0 : 0) + (c.include.tip ? r.tipCents ?? 0 : 0) - (c.include.discount ? r.discountCents ?? 0 : 0);
      const total = r.subtotalCents != null || itemsSum ? base + extra : r.totalCents ?? 0;
      setAmountStr((Math.max(0, total) / 100).toFixed(2));
    }
    setScanNote(c.itemized ? "Scanned · now pick who had each item" : "Scanned · check the amount, then split");
  };
  const applyTrip = (t: TripChoice) => {
    setDescription(t.description);
    setCategory("transport");
    setCategoryTouched(true);
    setAmountStr((t.amountCents / 100).toFixed(2));
    setNotes(t.notes);
    setScanNote(`Trip · ${t.distance} ${t.unit}`);
  };
  React.useEffect(() => {
    if (open && (startWithScan || sharedFile) && scanApi) setScanOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startWithScan]);
  React.useEffect(() => {
    if (open && editExpense && editReceiptImage) setAttachedImage(editReceiptImage);
  }, [open, editExpense, editReceiptImage]);
  const [receiptViewOpen, setReceiptViewOpen] = React.useState(false);
  React.useEffect(() => {
    if (!open || !startBill) return;
    setBillId(startBill.id);
    setAttachedImage(startBill.imageDataUrl);
    const sc = startBill.scan;
    if (sc.kind === "receipt" && sc.receipt) {
      applyReceipt({
        itemized: sc.receipt.items.length > 1,
        include: { tax: true, service: true, discount: true, tip: true },
        receipt: sc.receipt,
        imageDataUrl: startBill.imageDataUrl ?? "",
      });
    } else if (sc.kind === "odometer") {
      setScanOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startBill?.id]);

  const takeSnapshot = () =>
    setSnapshot({
      splitMethod,
      uiMethod,
      selectedIds,
      exactMap,
      pctMap,
      sharesMap,
      adjMap,
      paidByUserId,
      multiPay,
      payMap,
      groupId,
      billItems,
      billAdjs,
    });
  const restoreSnapshot = (sn: Snap) => {
    setSplitMethod(sn.splitMethod);
    setUiMethod(sn.uiMethod);
    setSelectedIds(sn.selectedIds);
    setExactMap(sn.exactMap);
    setPctMap(sn.pctMap);
    setSharesMap(sn.sharesMap);
    setAdjMap(sn.adjMap);
    setPaidByUserId(sn.paidByUserId);
    setMultiPay(sn.multiPay);
    setPayMap(sn.payMap);
    setGroupId(sn.groupId);
    setBillItems(sn.billItems);
    setBillAdjs(sn.billAdjs);
  };
  React.useEffect(() => {
    if (view !== "main") takeSnapshot();
  }, [view]);

  const SECTION = "border-t border-[var(--sw-line)] px-4 py-3";
  const LABEL = "mb-2 flex items-center justify-between text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";
  const SMALL_INPUT =
    "w-20 rounded-[4px] border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-2 py-1 text-right text-[15px] tabular-nums outline-none focus:border-[var(--sw-teal)]";

  const today = new Date().toISOString().slice(0, 10);
  const shortDate =
    expenseDate === today
      ? "Today"
      : new Date(`${expenseDate}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const payerLabel = multiPay
    ? `${Object.values(payMap).filter((v) => toNum(v) > 0).length || 2} people`
    : paidByUserId === actorUserId
      ? "you"
      : firstName(availableMembers.find((m) => m.userId === paidByUserId) ?? { userId: "", displayName: "someone", avatarColor: "" });
  const splitLabel =
    uiMethod === "items"
      ? "by items"
      : uiMethod === "adjust"
      ? "by adjustment"
      : splitMethod === "equal"
      ? selectedIds.length === availableMembers.length
        ? "equally"
        : "unequally"
      : ({ exact: "by amounts", percentage: "by percent", shares: "by shares", itemized: "by items" } as Record<string, string>)[splitMethod] ?? "unequally";
  // Split options open only once there is someone to split with, a description and an amount.
  // (Paid by always has a value: you, by default.)
  const splitMissing = [
    ...(!description.trim() ? ["a description"] : []),
    ...(amountCents <= 0 && uiMethod !== "items" ? ["an amount"] : []),
  ];
  const personal = selectedGroup ? selectedGroup.type === "personal" : pickedPeople.length === 0;
  const openSplit = () => {
    if (splitMissing.length === 0) setView("split");
  };
  const symbolOf = (code: string) => CURRENCIES.find((c) => c.code === code)?.symbol ?? code;

  const keyboardBox = useVisualViewport(open);
  const SUB_TITLES: Record<Exclude<typeof view, "main">, string> = {
    payer: "Who paid?",
    split: "Split options",
    group: "Choose a group",
    event: "Add to an event",
    more: "Notes & receipt",
  };

  return (
    <>
    {receiptViewOpen && attachedImage && (
      <ReceiptViewer
        src={attachedImage}
        alt="Receipt attached"
        onClose={() => setReceiptViewOpen(false)}
        onReplace={
          scanApi
            ? () => {
                setReceiptViewOpen(false);
                setScanOpen(true);
              }
            : undefined
        }
      />
    )}
    {scanApi && (
      <ScanSheet
        open={scanOpen}
        initialFile={sharedFile}
        currency={currency}
        onClose={() => setScanOpen(false)}
        onScan={scanApi.scan}
        onReceipt={async (c) => {
          setScanOpen(false);
          applyReceipt(c);
          if (c.imageDataUrl) setAttachedImage(c.imageDataUrl);
          try {
            if (!billId) setBillId(await scanApi.saveBill({ kind: "receipt", confidence: 1, receipt: c.receipt, odometer: null, summary: c.receipt.merchant ?? "Receipt" }, c.imageDataUrl));
          } catch {
            // the expense can still be saved; the receipt just won't be attached
          }
        }}
        onTrip={(t) => {
          setScanOpen(false);
          applyTrip(t);
        }}
        onAttach={async (image) => {
          const id = await scanApi.saveBill(
            { kind: "other", confidence: 0, receipt: null, odometer: null, summary: "Receipt photo" },
            image,
          );
          setBillId(id);
          setAttachedImage(image);
          setScanOpen(false);
        }}
        onSaveLater={async (result, image) => {
          await scanApi.saveBill(result, image);
          setScanOpen(false);
          scanApi.onSavedForLater();
        }}
      />
    )}
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[70] flex items-stretch justify-center text-[var(--sw-fg)] sm:items-center sm:p-4"
          style={{ ...keyboardBox, fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif' }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              if (view !== "main") setView("main");
              else onClose();
            }
          }}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.5 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={onClose}
            className="fixed inset-0 hidden bg-black sm:block"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={editExpense ? "Edit expense" : "Add an expense"}
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
            transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
            className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--sw-bg)] sm:h-[min(720px,92dvh)] sm:max-w-[460px] sm:rounded-[14px] sm:shadow-[0_10px_40px_rgba(0,0,0,0.35)]"
          >
            <form id="add-expense-form" onSubmit={handleSubmit} className="relative flex min-h-0 flex-1 flex-col">
              <AnimatePresence initial={false} mode="popLayout">
                {view === "main" ? (
                  <motion.div
                    key="main"
                    initial={{ x: "-30%", opacity: 0 }}
                    animate={{ x: 0, opacity: 1 }}
                    exit={{ x: "-30%", opacity: 0 }}
                    transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
                    className="flex min-h-0 flex-1 flex-col"
                  >
                    {/* Header: round ✕ · title · static Save (Open split) + teal ✓ (Finish) */}
                    <div className="flex shrink-0 items-center justify-between gap-2 px-4 pb-2 pt-[max(12px,env(safe-area-inset-top))]">
                      <button type="button" onClick={onClose} aria-label="Cancel" className={ROUND_BTN}>
                        <X className="h-6 w-6" />
                      </button>
                      <h2 className="min-w-0 flex-1 truncate text-center text-[20px] font-bold">
                        {editExpense ? "Edit expense" : copyExpense ? "Add again" : "Add an expense"}
                      </h2>
                      <div className="flex shrink-0 items-center gap-2">
                        {editExpense && onDelete && (
                          <button
                            type="button"
                            disabled={submitting || deleting}
                            onClick={async () => {
                              if (!confirmDelete) {
                                setConfirmDelete(true);
                                return;
                              }
                              setDeleting(true);
                              setError(null);
                              try {
                                await onDelete(editExpense.id);
                                onClose();
                              } catch (err) {
                                setError(err instanceof Error ? err.message : "Failed to delete expense");
                              } finally {
                                setDeleting(false);
                                setConfirmDelete(false);
                              }
                            }}
                            aria-label={confirmDelete ? "Tap again to delete" : "Delete expense"}
                            title={confirmDelete ? "Tap again to delete" : "Delete expense"}
                            aria-busy={deleting}
                            className={cn(
                              ROUND_BTN,
                              confirmDelete && "w-auto px-3 text-[14px] font-semibold text-[var(--sw-neg)]",
                            )}
                          >
                            {deleting ? (
                              <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" />
                            ) : confirmDelete ? (
                              "Delete?"
                            ) : (
                              <Trash2 className="h-5 w-5" />
                            )}
                          </button>
                        )}
                        {!personal && (
                          <button
                            type="button"
                            disabled={submitting || deleting}
                            onClick={() => void submitExpense(true)}
                            aria-label={pendingAction === "open" ? "Saving" : "Save as Open split (unfinished)"}
                            aria-busy={pendingAction === "open"}
                            title="Save as Open split — stays editable and excluded from overall balance"
                            className={cn(ROUND_BTN, editExpense?.status === "open" && "text-[var(--sw-pos)]")}
                          >
                            {pendingAction === "open" ? (
                              <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" />
                            ) : (
                              <Save className="h-5 w-5" />
                            )}
                          </button>
                        )}
                        <button
                          type="submit"
                          aria-label={pendingAction === "final" ? "Saving" : editExpense?.status === "open" ? "Finalize split" : "Save"}
                          title={editExpense?.status === "open" ? "Finish and finalize split" : "Save"}
                          aria-busy={pendingAction === "final"}
                          disabled={submitting || deleting}
                          className={cn(ROUND_BTN, "bg-[var(--sw-teal)] text-white")}
                        >
                          {pendingAction === "final" ? (
                            <Loader2 className="h-6 w-6 animate-spin motion-reduce:animate-none" />
                          ) : (
                            <Check className="h-6 w-6" />
                          )}
                        </button>
                      </div>
                    </div>

        {/* With you and: — chips + type-ahead over groups and people */}
        <div className="relative border-b border-[var(--sw-line)] px-4 py-2.5 text-[15px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span>
              With <strong>you</strong> and:
            </span>
            {selectedGroup && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--sw-line-strong)] bg-[var(--sw-bg-2)] py-0.5 pl-2 pr-1 text-[15px]">
                {selectedGroup.type === "personal" ? "Personal" : `All of ${selectedGroup.name}`}
                <button type="button" onClick={() => setGroupId("")} aria-label="Remove group" className="rounded-full px-1 text-[var(--sw-muted)] hover:text-[var(--sw-fg)]">
                  ×
                </button>
              </span>
            )}
            {!selectedGroup &&
              pickedPeople.map((p) => (
                <span key={p.userId} className="inline-flex items-center gap-1 rounded-full border border-[var(--sw-line-strong)] bg-[var(--sw-bg-2)] py-0.5 pl-0.5 pr-1 text-[15px]">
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
                ref={withRef}
                onFocus={() => setWithFocus(true)}
                onBlur={() => setTimeout(() => setWithFocus(false), 150)}
                placeholder={pickedPeople.length ? "" : "Just you · add names or a group"}
                className="min-w-[120px] flex-1 border-0 bg-transparent py-0.5 text-[15px] outline-none placeholder:text-[var(--sw-muted)]"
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
                  // Personal first: the one-tap answer to "nobody else".
                  const gs = groups
                    .filter((g) => !q || g.name.toLowerCase().includes(q) || (g.type === "personal" && "just me".includes(q)))
                    .sort((a, b) => Number(b.type === "personal") - Number(a.type === "personal"));
                  const ps = allParticipants.filter(
                    (p) =>
                      p.userId !== actorUserId &&
                      !pickedPeople.some((x) => x.userId === p.userId) &&
                      (!q || p.displayName.toLowerCase().includes(q)),
                  );
                  if (!gs.length && !ps.length)
                    return <li className="px-3 py-2 text-[15px] text-[var(--sw-muted)]">No matches</li>;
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
                            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[15px] hover:bg-[var(--sw-teal)] hover:text-white"
                          >
                            {g.type === "personal" ? (
                              <>
                                <span className="text-[17px]">👤</span> Personal · just you
                              </>
                            ) : (
                              <>
                                <span className="text-[17px]">👥</span> All of {g.name}
                              </>
                            )}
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
                            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[15px] hover:bg-[var(--sw-teal)] hover:text-white"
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

                    {/* Centre: category + description, currency + amount, the sentence */}
                    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-y-auto px-6 py-4">
                      <div className="relative flex w-full max-w-[340px] items-end gap-3">
                        <button
                          type="button"
                          onClick={() => setShowCategories((v) => !v)}
                          aria-label={`Category: ${CATEGORY_META[category].label}`}
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[8px] border-2 border-[var(--sw-fg)] text-[24px]"
                        >
                          {CATEGORY_META[category].emoji}
                        </button>
                        <input
                          type="text"
                          ref={descRef}
                          value={description}
                          onChange={(e) => {
                            setDescription(e.target.value);
                            if (!categoryTouched) setCategory(guessCategory(e.target.value));
                          }}
                          placeholder="Enter a description"
                          aria-label="Description"
                          className="min-w-0 flex-1 border-0 border-b-2 border-[var(--sw-line-strong)] bg-transparent pb-1 text-[17px] outline-none placeholder:text-[var(--sw-muted)] focus:border-[var(--sw-teal)] focus-visible:outline-none"
                        />
          <AnimatePresence>
            {showCategories && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.15 }}
                className="absolute left-0 top-[64px] z-20 w-[260px] rounded-[4px] border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] p-1 shadow-[0_5px_10px_rgba(0,0,0,0.2)]"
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
                      "flex w-full items-center gap-2.5 rounded-[3px] px-2.5 py-1.5 text-left text-[15px] hover:bg-[var(--sw-teal)] hover:text-white",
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
                      <div className="flex w-full max-w-[340px] items-end gap-3">
                        <label className="relative flex h-14 w-14 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border-2 border-[var(--sw-fg)] text-[20px] font-bold">
                          {symbolOf(currency)}
                          <select
                            value={currency}
                            onChange={(e) => setCurrency(e.target.value)}
                            aria-label="Currency"
                            className="absolute inset-0 cursor-pointer opacity-0"
                          >
                            {CURRENCIES.map((c) => (
                              <option key={c.code} value={c.code}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          ref={amountRef}
                          value={amountStr}
                          onChange={(e) => setAmountStr(sanitizeAmountInput(e.target.value))}
                          onFocus={() => {
                            if (amountBlurTimer.current) window.clearTimeout(amountBlurTimer.current);
                            setAmountFocused(true);
                          }}
                          onBlur={() => {
                            amountBlurTimer.current = window.setTimeout(() => setAmountFocused(false), 250);
                            // Leaving the field settles a sum into its result.
                            if (amountValue.isSum && amountValue.cents > 0) setAmountStr((amountValue.cents / 100).toFixed(2));
                          }}
                          placeholder="0.00"
                          aria-label="Amount"
                          className="min-w-0 flex-1 border-0 border-b-2 border-[var(--sw-line-strong)] bg-transparent pb-0.5 text-[28px] font-bold leading-none tabular-nums outline-none placeholder:text-[var(--sw-muted)] focus:border-[var(--sw-teal)] focus-visible:outline-none"
                        />
                      </div>
                      {/* Sums: the number pad has no + − × ÷, so they sit here while the amount is being typed. */}
                      {(amountFocused || amountValue.isSum) && (
                        <div className={cn("flex w-full max-w-[340px] items-center justify-end gap-2", !amountValue.isSum && "md:hidden")}>
                          <span className="mr-auto whitespace-nowrap text-[15px] tabular-nums text-[var(--sw-muted)]" aria-live="polite">
                            {amountValue.isSum && amountValue.cents > 0 ? `= ${formatCents(amountValue.cents, currency)}` : ""}
                          </span>
                          {(["+", "−", "×", "÷"] as const).map((op) => (
                            <button
                              key={op}
                              type="button"
                              // Keep the keyboard up: don't let the tap take focus from the amount.
                              onPointerDown={(e) => e.preventDefault()}
                              onClick={() => typeAmountOp(op)}
                              aria-label={{ "+": "Plus", "−": "Minus", "×": "Times", "÷": "Divided by" }[op]}
                              className="flex h-8 w-10 items-center justify-center rounded-[8px] border border-[var(--sw-line-strong)] text-[17px] font-bold text-[var(--sw-fg-2)] active:bg-[var(--sw-bg-2)] md:hidden"
                            >
                              {op}
                            </button>
                          ))}
                        </div>
                      )}
                      {personal ? (
                        <p className="mt-2 text-[15px] text-[var(--sw-muted)]">
                          Personal expense · only you see it
                        </p>
                      ) : (
                        <>
                      <p className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-2 text-[15px]">
                        Paid by
                        <button
                          type="button"
                          onClick={() => setView("payer")}
                          className="rounded-[8px] border-2 border-[var(--sw-fg)] px-3 py-1 font-bold"
                        >
                          {payerLabel}
                        </button>
                        and split
                        <button
                          type="button"
                          disabled={splitMissing.length > 0}
                          onClick={openSplit}
                          className={cn(
                            "rounded-[8px] border-2 border-[var(--sw-fg)] px-3 py-1 font-bold",
                            "disabled:cursor-default disabled:border-[var(--sw-line-strong)] disabled:text-[var(--sw-muted)] disabled:opacity-60",
                          )}
                        >
                          {splitLabel}
                        </button>
                      </p>
                      {scanNote && (
                        <p className="flex items-center gap-1.5 rounded-full bg-[var(--sw-tint)] px-3 py-1 text-[13px] font-bold text-[var(--sw-pos)]">
                          ✦ {scanNote}
                        </p>
                      )}
                      {amountCents > 0 && (
                        <p className="text-[15px] text-[var(--sw-muted)]" aria-live="polite">
                          {!splitSummary.valid ? (
                            <span className="text-[var(--sw-neg)]">{splitSummary.label}</span>
                          ) : myNet > 0 ? (
                            <>
                              You get back <strong className="text-[var(--sw-pos)]">{formatCents(myNet, currency)}</strong>
                            </>
                          ) : myNet < 0 ? (
                            <>
                              You owe <strong className="text-[var(--sw-neg)]">{formatCents(-myNet, currency)}</strong>
                            </>
                          ) : splitMethod === "equal" ? (
                            `${formatCents(Math.round(amountCents / Math.max(1, selectedIds.length)), currency)}/person`
                          ) : (
                            "No change for you"
                          )}
                        </p>
                      )}
                        </>
                      )}
                      {error && (
                        <p role="alert" className="w-full max-w-[340px] rounded-[6px] border border-[var(--sw-err-line)] bg-[var(--sw-err-bg)] px-3 py-2 text-[15px] text-[var(--sw-err-fg)]">
                          {error}
                        </p>
                      )}
                    </div>

                    {/* Bottom toolbar: date · group · receipt · notes */}
                    <div className="flex shrink-0 items-center gap-2 border-t border-[var(--sw-line)] px-3 py-2 pb-[max(8px,env(safe-area-inset-bottom))]">
                      <label className="relative overflow-hidden flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] px-1.5 py-1.5 text-[17px] hover:bg-[var(--sw-bg-2)]">
                        <Calendar className="h-6 w-6 text-[var(--sw-link)]" />
                        {shortDate}
                        <input
                          type="date"
                          value={expenseDate}
                          onChange={(e) => e.target.value && setExpenseDate(e.target.value)}
                          aria-label="Date"
                          className="absolute inset-0 h-full w-full min-w-0 cursor-pointer opacity-0"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setView("group")}
                        className="flex min-w-[96px] flex-1 items-center gap-1.5 rounded-[6px] px-1.5 py-1.5 text-left text-[17px] hover:bg-[var(--sw-bg-2)]"
                      >
                        <Users className="h-6 w-6 shrink-0 text-[var(--sw-orange)]" />
                        <span className="truncate">{selectedGroup?.name ?? (personal ? "Personal" : "No group")}</span>
                      </button>
                      {selectedGroup && (onCreateEvent || groupEvents.length > 0) && (
                        <button
                          type="button"
                          onClick={() => setView("event")}
                          aria-label={pickedEvent ? `Event: ${pickedEvent.name}` : "Add to an event"}
                          className={cn(
                            "flex max-w-[132px] shrink-0 items-center gap-1 rounded-[6px] p-2 text-[15px] hover:bg-[var(--sw-bg-2)]",
                            pickedEvent && "bg-[var(--sw-tint)] font-bold text-[var(--sw-pos)]",
                          )}
                        >
                          {pickedEvent ? (
                            <span className="text-[18px] leading-none">{pickedEvent.emoji}</span>
                          ) : (
                            <PartyPopper className="h-6 w-6 text-[var(--sw-orange)]" />
                          )}
                          {pickedEvent && <span className="truncate">{pickedEvent.name}</span>}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => (attachedImage ? setReceiptViewOpen(true) : scanApi ? setScanOpen(true) : setView("more"))}
                        aria-label={attachedImage ? "View receipt" : "Scan a receipt"}
                        className={cn("rounded-[6px] p-2 hover:bg-[var(--sw-bg-2)]", (receiptUrl || billId) && "bg-[var(--sw-tint)]")}
                      >
                        {attachedImage ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={attachedImage} alt="Receipt attached" className="h-6 w-6 rounded-[4px] object-cover ring-2 ring-[var(--sw-teal)]" />
                        ) : (
                          <Camera className="h-6 w-6 text-[var(--sw-pos)]" />
                        )}
                      </button>
                      <label
                        className={cn(
                          "relative flex shrink-0 cursor-pointer items-center gap-1 rounded-[6px] p-2 text-[13px] font-bold hover:bg-[var(--sw-bg-2)]",
                          isRecurring && "bg-[var(--sw-tint)] text-[var(--sw-pos)]",
                        )}
                      >
                        <Repeat className="h-6 w-6 text-[var(--sw-pos)]" />
                        {isRecurring && <span className="capitalize">{cadence}</span>}
                        <select
                          aria-label="Repeat"
                          value={isRecurring ? cadence : "never"}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v === "never") setIsRecurring(false);
                            else {
                              setIsRecurring(true);
                              setCadence(v as RecurringCadence);
                            }
                          }}
                          className="absolute inset-0 cursor-pointer opacity-0"
                        >
                          <option value="never">Does not repeat</option>
                          <option value="weekly">Every week</option>
                          <option value="biweekly">Every 2 weeks</option>
                          <option value="monthly">Every month</option>
                          <option value="yearly">Every year</option>
                        </select>
                      </label>
                      <button
                        type="button"
                        onClick={() => setView("more")}
                        aria-label="Notes"
                        className={cn("rounded-[6px] p-2 hover:bg-[var(--sw-bg-2)]", notes && "bg-[var(--sw-tint)]")}
                      >
                        <NotebookPen className="h-6 w-6 text-[var(--sw-pos)]" />
                      </button>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key={view}
                    initial={{ x: "100%" }}
                    animate={{ x: 0 }}
                    exit={{ x: "100%" }}
                    transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
                    className="absolute inset-0 flex flex-col bg-[var(--sw-bg)]"
                  >
                    <div className="flex shrink-0 items-center justify-between border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
                      <button
                        type="button"
                        onClick={() => {
                          if (snapshot) restoreSnapshot(snapshot);
                          setView("main");
                        }}
                        aria-label="Discard changes"
                        className={ROUND_BTN}
                      >
                        <X className="h-6 w-6" />
                      </button>
                      <h2 className="text-[20px] font-bold">{SUB_TITLES[view]}</h2>
                      <button
                        type="button"
                        onClick={() => setView("main")}
                        aria-label="Done"
                        className={cn(ROUND_BTN, "bg-[var(--sw-teal)] text-white")}
                      >
                        <Check className="h-6 w-6" />
                      </button>
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)]">
                      {view === "payer" && (
                        <>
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
                    "flex shrink-0 items-center gap-1.5 rounded-full border py-1 pl-1 pr-3 text-[15px] transition-colors",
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
                  "shrink-0 rounded-full border px-3 py-1 text-[15px] transition-colors",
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
                  <li key={m.userId} className="flex items-center gap-2 text-[15px]">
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

                        </>
                      )}
                      {view === "split" && (
                        <div className="flex min-h-full flex-col">
                          <div className="px-4 pt-5 text-center">
                            <p className="text-[17px] font-bold">{METHOD_INFO[uiMethod].title}</p>
                            <p className="mx-auto mt-1 max-w-[340px] text-[17px] text-[var(--sw-fg-2)]">{METHOD_INFO[uiMethod].body}</p>
                          </div>
                          <div role="tablist" aria-label="How to split" className="mt-5 grid grid-cols-6 gap-2 px-4">
                            {(["equal", "exact", "percentage", "shares", "adjust", "items"] as const).map((m) => {
                              const on = uiMethod === m;
                              return (
                                <button
                                  key={m}
                                  type="button"
                                  role="tab"
                                  aria-selected={on}
                                  aria-label={METHOD_INFO[m].title}
                                  onClick={() => chooseMethod(m)}
                                  className={cn(
                                    "flex h-12 items-center justify-center rounded-[3px] border-2 text-[17px] font-bold transition-colors",
                                    on
                                      ? "border-[var(--sw-teal)] bg-[var(--sw-teal)] text-white"
                                      : "border-[var(--sw-line-strong)] bg-[var(--sw-bg)] text-[var(--sw-muted)]",
                                  )}
                                >
                                  {m === "shares" ? (
                                    <Columns3 className="h-6 w-6" />
                                  ) : m === "items" ? (
                                    <ListChecks className="h-6 w-6" />
                                  ) : (
                                    METHOD_INFO[m].glyph
                                  )}
                                </button>
                              );
                            })}
                          </div>
                          {uiMethod === "items" ? (
                            <ItemizedEditor
                              people={availableMembers.map((m) => ({ userId: m.userId, name: firstName(m), color: m.avatarColor }))}
                              currency={currency}
                              items={billItems}
                              setItems={setBillItems}
                              adjustments={billAdjs}
                              setAdjustments={setBillAdjs}
                            />
                          ) : (
                          <>
                          <ul className="mt-4 flex-1 divide-y divide-[var(--sw-line)] border-t border-[var(--sw-line)]">
                            {availableMembers.map((m) => {
                              const included = selectedIds.includes(m.userId);
                              const owed = owedById.get(m.userId) ?? 0;
                              return (
                                <li key={m.userId} className="flex items-center gap-4 px-4 py-3">
                                  <SwAvatar name={cleanName(m)} seed={m.userId} color={m.avatarColor} size={48} />
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-[17px]">{m.userId === actorUserId ? actorName.replace(/ \(You\)$/, "") : cleanName(m)}</p>
                                    {uiMethod !== "equal" && amountCents > 0 && (
                                      <p className="text-[15px] text-[var(--sw-muted)]">{formatCents(Math.round(owed), currency)}</p>
                                    )}
                                  </div>
                                  {uiMethod === "equal" && (
                                    <button
                                      type="button"
                                      role="checkbox"
                                      aria-checked={included}
                                      aria-label={`${cleanName(m)} owes a share`}
                                      onClick={() => toggleParticipant(m.userId)}
                                      className={cn(
                                        "flex h-8 w-8 items-center justify-center rounded-full border-2",
                                        included
                                          ? "border-[var(--sw-teal)] bg-[var(--sw-teal)] text-white"
                                          : "border-[var(--sw-line-strong)]",
                                      )}
                                    >
                                      {included && <Check className="h-5 w-5" strokeWidth={3} />}
                                    </button>
                                  )}
                                  {(uiMethod === "exact" || uiMethod === "adjust") && (
                                    <span className="flex items-center gap-1 text-[15px] text-[var(--sw-muted)]">
                                      {uiMethod === "adjust" ? "+" : ""}
                                      {CURRENCIES.find((c) => c.code === currency)?.symbol}
                                      <input
                                        type="number"
                                        inputMode="decimal"
                                        step="0.01"
                                        min="0"
                                        placeholder="0.00"
                                        aria-label={`${cleanName(m)} ${uiMethod === "adjust" ? "adjustment" : "owes"}`}
                                        value={(uiMethod === "adjust" ? adjMap : exactMap)[m.userId] ?? ""}
                                        onChange={(e) =>
                                          (uiMethod === "adjust" ? setAdjMap : setExactMap)((p) => ({ ...p, [m.userId]: e.target.value }))
                                        }
                                        className="w-24 border-0 border-b-2 border-[var(--sw-line-strong)] bg-transparent text-right text-[17px] text-[var(--sw-fg)] tabular-nums outline-none focus:border-[var(--sw-teal)] focus-visible:outline-none"
                                      />
                                    </span>
                                  )}
                                  {uiMethod === "percentage" && (
                                    <span className="flex items-center gap-1 text-[15px] text-[var(--sw-muted)]">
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
                                        className="w-16 border-0 border-b-2 border-[var(--sw-line-strong)] bg-transparent text-right text-[17px] text-[var(--sw-fg)] tabular-nums outline-none focus:border-[var(--sw-teal)] focus-visible:outline-none"
                                      />
                                      %
                                    </span>
                                  )}
                                  {uiMethod === "shares" && (
                                    <span className="flex items-center gap-1.5 text-[17px] text-[var(--sw-muted)]">
                                      <input
                                        type="number"
                                        inputMode="decimal"
                                        step="0.5"
                                        min="0"
                                        aria-label={`${cleanName(m)} shares`}
                                        value={sharesMap[m.userId] ?? "1"}
                                        onChange={(e) => setSharesMap((p) => ({ ...p, [m.userId]: e.target.value }))}
                                        className="w-14 border-0 border-b-2 border-[var(--sw-line-strong)] bg-transparent text-right text-[17px] text-[var(--sw-fg)] tabular-nums outline-none focus:border-[var(--sw-teal)] focus-visible:outline-none"
                                      />
                                      share(s)
                                    </span>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                          {/* Bottom summary bar */}
                          <div className="sticky bottom-0 flex items-center border-t border-[var(--sw-line)] bg-[var(--sw-bg)] px-4 py-4 pb-[max(16px,env(safe-area-inset-bottom))]">
                            <div className="flex-1 text-center" aria-live="polite">
                              {uiMethod === "equal" ? (
                                <>
                                  <p className="text-[17px] font-bold">
                                    {formatCents(Math.round(amountCents / Math.max(1, selectedIds.length)), currency)}/person
                                  </p>
                                  <p className="text-[15px] text-[var(--sw-muted)]">
                                    ({selectedIds.length} {selectedIds.length === 1 ? "person" : "people"})
                                  </p>
                                </>
                              ) : uiMethod === "shares" ? (
                                <>
                                  <p className="text-[17px] font-bold">
                                    {selectedIds.reduce((a, id) => a + toNum(sharesMap[id] ?? "1"), 0)} total shares
                                  </p>
                                  <p className="text-[15px] text-[var(--sw-muted)]">{formatCents(amountCents, currency)} split by shares</p>
                                </>
                              ) : uiMethod === "adjust" ? (
                                <>
                                  <p className={cn("text-[17px] font-bold", adjOver && "text-[var(--sw-neg)]")}>
                                    {adjOver
                                      ? "Adjustments are more than the total"
                                      : `${formatCents(Math.round(adjBase), currency)}/person + adjustments`}
                                  </p>
                                  <p className="text-[15px] text-[var(--sw-muted)]">({availableMembers.length} people)</p>
                                </>
                              ) : progress ? (
                                <>
                                  <p
                                    className={cn(
                                      "text-[17px] font-bold",
                                      progress.done === progress.target
                                        ? "text-[var(--sw-pos)]"
                                        : progress.done > progress.target && "text-[var(--sw-neg)]",
                                    )}
                                  >
                                    {fmtProgress(progress.done, progress.unit)} of {fmtProgress(progress.target, progress.unit)}
                                  </p>
                                  <p className="text-[15px] text-[var(--sw-muted)]">
                                    {progress.done === progress.target
                                      ? "All assigned"
                                      : progress.done > progress.target
                                        ? `${fmtProgress(progress.done - progress.target, progress.unit)} over`
                                        : `${fmtProgress(progress.target - progress.done, progress.unit)} left`}
                                  </p>
                                </>
                              ) : null}
                            </div>
                            {uiMethod === "equal" && availableMembers.length > 1 && (
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={selectedIds.length === availableMembers.length}
                                onClick={() =>
                                  setSelectedIds(
                                    selectedIds.length === availableMembers.length ? [paidByUserId] : availableMembers.map((m) => m.userId),
                                  )
                                }
                                className="flex items-center gap-3 border-l border-[var(--sw-line)] pl-6 text-[17px]"
                              >
                                All
                                <span
                                  className={cn(
                                    "flex h-8 w-8 items-center justify-center rounded-full border-2",
                                    selectedIds.length === availableMembers.length
                                      ? "border-[var(--sw-teal)] bg-[var(--sw-teal)] text-white"
                                      : "border-[var(--sw-line-strong)]",
                                  )}
                                >
                                  {selectedIds.length === availableMembers.length && <Check className="h-5 w-5" strokeWidth={3} />}
                                </span>
                              </button>
                            )}
                            {(uiMethod === "exact" || uiMethod === "percentage") && progress && progress.done < progress.target && (
                              <button
                                type="button"
                                onClick={splitRestEvenly}
                                className="border-l border-[var(--sw-line)] pl-4 text-[15px] font-bold text-[var(--sw-link)]"
                              >
                                Split the rest
                              </button>
                            )}
                          </div>
                          </>
                          )}
                        </div>
                      )}
                      {view === "group" && (
                        <ul className="divide-y divide-[var(--sw-line)]">
                          {[{ id: "", name: "No group (personal, or just people)" }, ...groups.map((g) => ({ id: g.id, name: g.name }))].map((g) => (
                            <li key={g.id || "none"}>
                              <button
                                type="button"
                                onClick={() => {
                                  setGroupId(g.id);
                                  const grp = groups.find((x) => x.id === g.id);
                                  if (grp) setCurrency(grp.defaultCurrency);
                                  setPickedPeople([]);
                                  setView("main");
                                  if (!g.id) setTimeout(() => withRef.current?.focus(), 300);
                                }}
                                className={cn(
                                  "flex w-full items-center gap-3 px-4 py-3 text-left text-[17px] hover:bg-[var(--sw-bg-2)]",
                                  groupId === g.id && "font-bold text-[var(--sw-pos)]",
                                )}
                              >
                                <Users className="h-5 w-5 text-[var(--sw-orange)]" />
                                <span className="flex-1 truncate">{g.name}</span>
                                {groupId === g.id && <Check className="h-5 w-5" />}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      {view === "event" && (
                        <div>
                          <ul className="divide-y divide-[var(--sw-line)] border-b border-[var(--sw-line)]">
                            {[{ id: "", emoji: "", name: "No event" }, ...groupEvents].map((ev) => (
                              <li key={ev.id || "none"}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEventId(ev.id);
                                    setView("main");
                                  }}
                                  className={cn(
                                    "flex w-full items-center gap-3 px-4 py-3 text-left text-[17px] hover:bg-[var(--sw-bg-2)]",
                                    eventId === ev.id && "font-bold text-[var(--sw-pos)]",
                                  )}
                                >
                                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--sw-tint)] text-[18px]">
                                    {ev.emoji || <X className="h-4 w-4 text-[var(--sw-muted)]" />}
                                  </span>
                                  <span className="flex-1 truncate">{ev.name}</span>
                                  {eventId === ev.id && <Check className="h-5 w-5" />}
                                </button>
                              </li>
                            ))}
                          </ul>
                          {onCreateEvent && (
                            <div className="flex items-center gap-2 px-4 py-3">
                              <Plus className="h-5 w-5 shrink-0 text-[var(--sw-teal)]" />
                              <input
                                value={newEventName}
                                onChange={(e) => setNewEventName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    (e.currentTarget.nextElementSibling as HTMLButtonElement | null)?.click();
                                  }
                                }}
                                placeholder="New event, e.g. Sam's birthday party"
                                aria-label="New event name"
                                className="min-w-0 flex-1 border-b border-[var(--sw-line-strong)] bg-transparent py-1 text-[17px] outline-none focus:border-[var(--sw-teal)]"
                              />
                              <button
                                type="button"
                                disabled={!newEventName.trim() || creatingEvent}
                                onClick={async () => {
                                  if (!groupId || !newEventName.trim()) return;
                                  setCreatingEvent(true);
                                  try {
                                    const ev = await onCreateEvent(groupId, newEventName.trim());
                                    setMadeEvents((list) => [ev, ...list]);
                                    setEventId(ev.id);
                                    setNewEventName("");
                                    setView("main");
                                  } catch {
                                    setError("Could not create the event. Try again.");
                                  } finally {
                                    setCreatingEvent(false);
                                  }
                                }}
                                className="shrink-0 text-[15px] font-bold text-[var(--sw-teal)] disabled:opacity-40"
                              >
                                {creatingEvent ? "Adding…" : "Add"}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                      {view === "more" && (
                        <div className="space-y-5 px-4 py-4 text-[15px]">
                          <label className="block">
                            <span className="text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">Notes</span>
                            <textarea
                              value={notes}
                              onChange={(e) => setNotes(e.target.value)}
                              placeholder="Add notes"
                              rows={4}
                              className="mt-1 w-full rounded-[6px] border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-3 py-2 text-[17px] outline-none focus:border-[var(--sw-teal)]"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">Receipt link</span>
                            <input
                              type="url"
                              value={receiptUrl}
                              onChange={(e) => setReceiptUrl(e.target.value)}
                              placeholder="https://…"
                              className="mt-1 w-full rounded-[6px] border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-3 py-2 text-[17px] outline-none focus:border-[var(--sw-teal)]"
                            />
                            <span className="mt-1 block text-[13px] text-[var(--sw-muted)]">Photo upload isn&rsquo;t available yet — paste a link to the receipt.</span>
                          </label>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
              <button type="submit" hidden aria-hidden />
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
    </>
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
