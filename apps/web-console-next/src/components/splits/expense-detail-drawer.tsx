"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { ChevronLeft, CopyPlus, ImageIcon, Pencil, Send, Trash2 } from "lucide-react";
import { ReceiptViewer } from "./receipt-viewer";
import type { SplitComment, SplitExpense, SplitExpenseHistoryEntry } from "@saas/contracts/splits";
import { CATEGORY_META, formatCents } from "@/lib/splits-format";
import { ROUND_BTN, TapGroup, TapName } from "./kit";
import { cn } from "@/lib/cn";
import { SwAvatar, SW_BTN, SW_BTN_GREY, SW_BTN_MAIN } from "./sw-ui";

interface ExpenseDetailInlineProps {
  expense: SplitExpense;
  memberNames: Map<string, string>;
  memberColors: Map<string, string>;
  comments: SplitComment[];
  history?: SplitExpenseHistoryEntry[];
  loadingComments: boolean;
  onAddComment: (expenseId: string, body: string) => Promise<void>;
  onDeleteExpense: (expenseId: string, opts?: { deleteReceipt: boolean }) => Promise<void>;
  onEdit: () => void;
  onCopy: () => void;
  /** Nudge unclaimed group members on an unfinished Open split. */
  onNudge?: (() => Promise<void>) | undefined;
  /** The scanned receipt photo attached to this expense, if any. */
  receiptImage?: string | null;
  /** Groups this expense can move to (Personal ↔ a group); empty hides the control. */
  moveTargets?: Array<{ id: string; name: string }>;
  onMove?: (groupId: string) => Promise<void>;
}

/** "Move to…": a plain select, so it reads as one more action, not a new screen. */
function MoveTo({ targets, onMove }: { targets?: Array<{ id: string; name: string }> | undefined; onMove?: ((groupId: string) => Promise<void>) | undefined }) {
  const [busy, setBusy] = React.useState(false);
  if (!targets?.length || !onMove) return null;
  return (
    <select
      aria-label="Move to"
      value=""
      disabled={busy}
      onChange={async (e) => {
        const id = e.target.value;
        if (!id) return;
        setBusy(true);
        try {
          await onMove(id);
        } finally {
          setBusy(false);
        }
      }}
      className={cn(SW_BTN, SW_BTN_GREY, "px-2 py-1 text-[15px]")}
    >
      <option value="">{busy ? "Moving…" : "Move to…"}</option>
      {targets.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </select>
  );
}

/** Delete confirmation. With a receipt attached, a box (ticked by default) also deletes it; unticked, it goes back to Bills as unsplit. */
function DeleteConfirm({
  hasReceipt,
  onDelete,
  onCancel,
}: {
  hasReceipt: boolean;
  onDelete: (opts: { deleteReceipt: boolean }) => Promise<void>;
  onCancel: () => void;
}) {
  const [withReceipt, setWithReceipt] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  return (
    <div className="space-y-2 rounded-[4px] border border-[var(--sw-err-line)] bg-[var(--sw-err-bg)] p-3 text-[15px] text-[var(--sw-err-fg)]">
      <p>Are you sure you want to delete this expense?</p>
      {hasReceipt && (
        <label className="flex items-start gap-2 text-[var(--sw-fg)]">
          <input type="checkbox" checked={withReceipt} onChange={(e) => setWithReceipt(e.target.checked)} className="mt-1 h-4 w-4 accent-[var(--sw-neg)]" />
          <span>
            Also delete the receipt
            {!withReceipt && <span className="block text-[13px] text-[var(--sw-muted)]">It goes back to Bills as unsplit.</span>}
          </span>
        </label>
      )}
      <div className="flex gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onDelete({ deleteReceipt: hasReceipt && withReceipt });
            } finally {
              setBusy(false);
            }
          }}
          className={cn(SW_BTN, SW_BTN_MAIN, "px-3 py-1 text-[15px]")}
        >
          {busy ? "Deleting…" : "Delete"}
        </button>
        <button type="button" onClick={onCancel} className={cn(SW_BTN, SW_BTN_GREY, "px-3 py-1 text-[15px]")}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/**
 * Splitwise expands an expense in place: the row grows (height + fade, ~200ms)
 * into a summary header, the per-person "paid / owes" list on the left and
 * "NOTES AND COMMENTS" on the right.
 */
export function ExpenseDetailInline({
  expense,
  memberNames,
  memberColors,
  comments,
  history = [],
  loadingComments,
  onAddComment,
  onDeleteExpense,
  onEdit,
  onCopy,
  onNudge,
  receiptImage = null,
  moveTargets,
  onMove,
}: ExpenseDetailInlineProps) {
  const [receiptOpen, setReceiptOpen] = React.useState(false);
  const [commentText, setCommentText] = React.useState("");
  const [sending, setSending] = React.useState(false);

  const nameOf = (uid: string) => memberNames.get(uid) ?? uid.slice(0, 8);
  const cat = CATEGORY_META[expense.category] ?? CATEGORY_META.general;

  const people = React.useMemo(() => {
    const ids = new Set<string>([
      ...expense.payers.map((p) => p.userId),
      ...expense.shares.map((s) => s.userId),
    ]);
    return [...ids].map((uid) => ({
      uid,
      paid: expense.payers.find((p) => p.userId === uid)?.paidCents ?? 0,
      owes: expense.shares.find((s) => s.userId === uid)?.owedCents ?? 0,
    }));
  }, [expense]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    setSending(true);
    try {
      await onAddComment(expense.id, commentText.trim());
      setCommentText("");
    } finally {
      setSending(false);
    }
  };

  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [nudging, setNudging] = React.useState(false);

  const created = new Date(expense.createdAt).toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className="overflow-hidden border-b border-[var(--sw-line)] bg-[var(--sw-bg)]"
    >
      <div className="flex gap-4 border-b border-[var(--sw-line)] bg-[var(--sw-bg-2)] px-4 py-4 sm:pl-14">
        <div className="flex h-[74px] w-[74px] shrink-0 items-center justify-center rounded-[4px] border border-[var(--sw-line)] bg-[var(--sw-bg)] text-[38px]">
          {cat.emoji}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-[17px]">{expense.description}</p>
            {expense.status === "open" && (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-[5px] border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-1.5 py-[1px] text-[11px] font-medium text-[var(--sw-fg-2)]">
                <span className="sw-calm-dot h-1.5 w-1.5 rounded-full bg-[var(--sw-pos)]" />
                Open
              </span>
            )}
          </div>
          <p className="text-[24px] font-bold leading-tight">
            {formatCents(expense.amountCents, expense.currency)}
          </p>
          {expense.status === "open" && (
            <p className="text-[13px] text-[var(--sw-muted)]">
              Unfinished Open split · not included in overall balances until finalized
            </p>
          )}
          <p className="text-[13px] text-[var(--sw-muted)]">
            Added by <TapName userId={expense.createdBy}>{nameOf(expense.createdBy)}</TapName> on {created}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={onEdit}
              className={cn(SW_BTN, SW_BTN_MAIN, "px-3 py-1 text-[15px]")}
            >
              Edit expense
            </button>
            {expense.status === "open" && onNudge && (
              <button
                type="button"
                disabled={nudging}
                onClick={async () => {
                  setNudging(true);
                  try {
                    await onNudge();
                  } finally {
                    setNudging(false);
                  }
                }}
                className={cn(SW_BTN, SW_BTN_GREY, "px-3 py-1 text-[15px]")}
              >
                {nudging ? "Nudging…" : "Nudge unclaimed"}
              </button>
            )}
            <button
              type="button"
              onClick={onCopy}
              className={cn(SW_BTN, SW_BTN_GREY, "px-3 py-1 text-[15px]")}
            >
              Add again
            </button>
            <MoveTo targets={moveTargets} onMove={onMove} />
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className={cn(SW_BTN, SW_BTN_GREY, "px-3 py-1 text-[15px]")}
            >
              Delete expense
            </button>
          </div>
          {confirmDelete && (
            <div className="mt-2">
              <DeleteConfirm hasReceipt={!!receiptImage} onDelete={(o) => onDeleteExpense(expense.id, o)} onCancel={() => setConfirmDelete(false)} />
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-4 px-4 py-4 sm:grid-cols-2 sm:pl-14">
        <ul className="space-y-2.5">
          {people.map((p) => (
            <li key={p.uid} className="flex items-center gap-2.5 text-[15px]">
              <TapName userId={p.uid} className="shrink-0"><SwAvatar name={nameOf(p.uid)} color={memberColors.get(p.uid) ?? "#8a5a00"} size={30} /></TapName>
              <span>
                <TapName userId={p.uid}><strong>{nameOf(p.uid)}</strong></TapName>
                {p.paid > 0 ? (
                  <>
                    {" "}paid <strong className="text-[var(--sw-pos)]">{formatCents(p.paid, expense.currency)}</strong>
                    {p.owes > 0 && (
                      <>
                        {" "}and owes <strong className="text-[var(--sw-neg)]">{formatCents(p.owes, expense.currency)}</strong>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    {" "}owes <strong className="text-[var(--sw-neg)]">{formatCents(p.owes, expense.currency)}</strong>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>

        <div>
          <p className="border-b border-[var(--sw-line)] pb-1 text-[13px] font-bold uppercase text-[var(--sw-muted)]">
            Notes and comments
          </p>
          {expense.notes && (
            <p className="mt-2 whitespace-pre-line rounded-[3px] bg-[var(--sw-note-bg)] px-2.5 py-1.5 text-[15px] text-[var(--sw-note-fg)]">
              {expense.notes}
            </p>
          )}
          {receiptImage && (
            <button type="button" onClick={() => setReceiptOpen(true)} className="mt-2 flex items-center gap-2 text-left text-[15px] text-[var(--sw-link)] hover:underline">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={receiptImage} alt="" className="h-12 w-10 rounded-[3px] object-cover" />
              <ImageIcon className="h-4 w-4" /> View receipt
            </button>
          )}
          {receiptOpen && receiptImage && <ReceiptViewer src={receiptImage} alt="Scanned receipt" onClose={() => setReceiptOpen(false)} />}
          {expense.receiptUrl && (
            <a href={expense.receiptUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-[15px] text-[var(--sw-link)] hover:underline">
              🧾 View receipt
            </a>
          )}
          <div className="mt-2 space-y-2">
            {loadingComments ? (
              <p className="text-[13px] text-[var(--sw-muted)]">Loading…</p>
            ) : (
              comments.map((c) => (
                <div key={c.id} className="rounded-[3px] border border-[var(--sw-line)] bg-[var(--sw-bg-2)] px-2.5 py-1.5 text-[15px]">
                  <p className="text-[13px]">
                    <strong>{c.authorName}</strong>{" "}
                    <span className="text-[var(--sw-muted)]">{new Date(c.createdAt).toLocaleDateString()}</span>
                  </p>
                  <p>{c.body}</p>
                </div>
              ))
            )}
          </div>
          <HistoryList history={history} currency={expense.currency} nameOf={nameOf} />
          <form onSubmit={handleSend} className="mt-2">
            <textarea
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Add a comment"
              rows={2}
              className="w-full rounded-[3px] border border-[var(--sw-line-strong)] px-2 py-1.5 text-[15px] outline-none focus:border-[var(--sw-accent)]"
            />
            <div className="mt-1 text-right">
              <button
                type="submit"
                disabled={sending || !commentText.trim()}
                className={cn(SW_BTN, SW_BTN_MAIN, "px-3 py-1 text-[15px]")}
              >
                Post
              </button>
            </div>
          </form>
        </div>
      </div>
    </motion.div>
  );
}

/**
 * Splitwise app expense page: pushed in from the right like an iOS screen,
 * with back, edit and delete in the bar and a comment box pinned to the bottom.
 */
export function ExpenseDetailPage({
  expense,
  groupName,
  memberNames,
  memberColors,
  comments,
  history = [],
  loadingComments,
  onBack,
  onAddComment,
  onDeleteExpense,
  onEdit,
  onCopy,
  onNudge,
  receiptImage = null,
  moveTargets,
  onMove,
}: ExpenseDetailInlineProps & { groupName: string | null; onBack: () => void }) {
  const [receiptOpen, setReceiptOpen] = React.useState(false);
  const [commentText, setCommentText] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [nudging, setNudging] = React.useState(false);
  const nameOf = (uid: string) => memberNames.get(uid) ?? uid.slice(0, 8);
  const cat = CATEGORY_META[expense.category] ?? CATEGORY_META.general;
  const people = [...new Set([...expense.payers.map((p) => p.userId), ...expense.shares.map((s) => s.userId)])].map(
    (uid) => ({
      uid,
      paid: expense.payers.find((p) => p.userId === uid)?.paidCents ?? 0,
      owes: expense.shares.find((s) => s.userId === uid)?.owedCents ?? 0,
    }),
  );
  const created = new Date(expense.createdAt).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    setSending(true);
    try {
      await onAddComment(expense.id, commentText.trim());
      setCommentText("");
    } finally {
      setSending(false);
    }
  };

  return (
    <motion.div
      initial={{ x: "100%" }}
      animate={{ x: 0 }}
      exit={{ x: "100%" }}
      transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
      className="fixed inset-0 z-[60] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
      style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif' }}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
        <button type="button" onClick={onBack} aria-label="Back" className={ROUND_BTN}>
          <ChevronLeft className="h-6 w-6" />
        </button>
        <div className="flex items-center gap-2">
          {receiptImage && (
            <button type="button" onClick={() => setReceiptOpen(true)} aria-label="View receipt" className={ROUND_BTN}>
              <ImageIcon className="h-5 w-5" />
            </button>
          )}
          <button type="button" onClick={() => setConfirmDelete(true)} aria-label="Delete expense" className={ROUND_BTN}>
            <Trash2 className="h-5 w-5" />
          </button>
          <button type="button" onClick={onCopy} aria-label="Add again" className={ROUND_BTN}>
            <CopyPlus className="h-5 w-5" />
          </button>
          <button type="button" onClick={onEdit} aria-label="Edit expense" className={ROUND_BTN}>
            <Pencil className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="flex gap-4 px-4 py-5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[6px] border border-[var(--sw-line)] bg-[var(--sw-bg-2)] text-[24px]">
            {cat.emoji}
          </div>
          <div className="min-w-0">
            <p className="text-[17px] leading-tight">{expense.description}</p>
            <p className="text-[28px] font-bold leading-tight">{formatCents(expense.amountCents, expense.currency)}</p>
            <p className="text-[13px] text-[var(--sw-muted)]">
              Added by <TapName userId={expense.createdBy}>{nameOf(expense.createdBy)}</TapName> on {created}
            </p>
            {groupName && (
              <TapGroup groupId={expense.groupId} className="mt-1 !mx-0 inline-block rounded-[3px] bg-[var(--sw-bg-3)] !px-1.5 text-[13px] text-[var(--sw-fg-2)]">{groupName}</TapGroup>
            )}
            <div className="mt-2">
              <MoveTo targets={moveTargets} onMove={onMove} />
            </div>
          </div>
        </div>

        {confirmDelete && (
          <div className="mx-4 mb-3">
            <DeleteConfirm hasReceipt={!!receiptImage} onDelete={(o) => onDeleteExpense(expense.id, o)} onCancel={() => setConfirmDelete(false)} />
          </div>
        )}

        <ul className="border-t border-[var(--sw-line)] px-4 py-3">
          {people.map((p) => (
            <li key={p.uid} className="flex items-center gap-3 py-2 text-[17px]">
              <TapName userId={p.uid} className="shrink-0"><SwAvatar name={nameOf(p.uid)} color={memberColors.get(p.uid) ?? "#8a5a00"} size={36} /></TapName>
              <span>
                <TapName userId={p.uid}><strong>{nameOf(p.uid)}</strong></TapName>
                {p.paid > 0 ? (
                  <>
                    {" "}paid <strong className="text-[var(--sw-pos)]">{formatCents(p.paid, expense.currency)}</strong>
                    {p.owes > 0 && <> and owe{nameOf(p.uid) === "You" ? "" : "s"} <strong className="text-[var(--sw-neg)]">{formatCents(p.owes, expense.currency)}</strong></>}
                  </>
                ) : (
                  <> owe{nameOf(p.uid) === "You" ? "" : "s"} <strong className="text-[var(--sw-neg)]">{formatCents(p.owes, expense.currency)}</strong></>
                )}
              </span>
            </li>
          ))}
        </ul>

        {receiptImage && (
          <div className="border-t border-[var(--sw-line)] px-4 py-3">
            <p className="pb-2 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">Receipt</p>
            <button type="button" onClick={() => setReceiptOpen(true)} className="flex w-full items-center gap-3 rounded-2xl bg-[var(--sw-bg-2)] p-2 text-left">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={receiptImage} alt="Scanned receipt" className="h-20 w-16 rounded-xl object-cover" />
              <span className="flex-1 text-[15px]">
                <span className="block font-bold">Scanned receipt</span>
                <span className="text-[13px] text-[var(--sw-muted)]">Tap to view</span>
              </span>
            </button>
          </div>
        )}
        {receiptOpen && receiptImage && <ReceiptViewer src={receiptImage} alt="Scanned receipt" onClose={() => setReceiptOpen(false)} />}
        {expense.receiptUrl && (
          <a href={expense.receiptUrl} target="_blank" rel="noopener noreferrer" className="block border-t border-[var(--sw-line)] px-4 py-3 text-[17px] text-[var(--sw-link)]">
            🧾 View receipt
          </a>
        )}
        {expense.notes && (
          <div className="border-t border-[var(--sw-line)] px-4 py-3">
            <p className="text-[13px] font-bold uppercase text-[var(--sw-muted)]">Notes</p>
            <p className="mt-1 whitespace-pre-line text-[15px]">{expense.notes}</p>
          </div>
        )}

        {history.length > 0 && (
          <div className="border-t border-[var(--sw-line)] px-4 py-3">
            <HistoryList history={history} currency={expense.currency} nameOf={nameOf} />
          </div>
        )}
        <div className="border-t border-[var(--sw-line)] px-4 py-3">
          <p className="text-[13px] font-bold uppercase text-[var(--sw-muted)]">Comments</p>
          {loadingComments ? (
            <p className="mt-2 text-[15px] text-[var(--sw-muted)]">Loading…</p>
          ) : comments.length === 0 ? (
            <p className="mt-2 text-[15px] text-[var(--sw-muted)]">No comments yet.</p>
          ) : (
            comments.map((c) => (
              <div key={c.id} className="mt-2 rounded-[8px] bg-[var(--sw-bg-2)] px-3 py-2 text-[15px]">
                <p className="text-[13px]">
                  <strong>{c.authorName}</strong>{" "}
                  <span className="text-[var(--sw-muted)]">{new Date(c.createdAt).toLocaleDateString()}</span>
                </p>
                <p>{c.body}</p>
              </div>
            ))
          )}
        </div>
      </div>

      <form onSubmit={send} className="flex shrink-0 items-center gap-2 border-t border-[var(--sw-line)] bg-[var(--sw-bg)] px-3 py-2 pb-safe">
        <input
          value={commentText}
          onChange={(e) => setCommentText(e.target.value)}
          placeholder="Add a comment"
          className="min-w-0 flex-1 rounded-full border border-[var(--sw-line-strong)] px-4 py-2 text-[17px] outline-none focus:border-[var(--sw-accent)]"
        />
        <button
          type="submit"
          disabled={sending || !commentText.trim()}
          aria-label="Send comment"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--sw-main)] text-[var(--sw-on-main)] disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </motion.div>
  );
}

const FIELD_LABEL: Record<string, string> = {
  description: "the description",
  amount: "the amount",
  currency: "the currency",
  category: "the category",
  date: "the date",
  notes: "the notes",
  payer: "who paid",
  split: "how it is split",
  receipt: "the receipt link",
};

/** "marvel changed the amount from $20.00 to $25.00 · Nov 28" */
function HistoryList({
  history,
  currency,
  nameOf,
}: {
  history: SplitExpenseHistoryEntry[];
  currency: string;
  nameOf: (uid: string) => string;
}) {
  if (history.length === 0) return null;
  const fmt = (field: string, v: string | number | null) =>
    v === null || v === ""
      ? "nothing"
      : field === "amount" && typeof v === "number"
        ? formatCents(v, currency)
        : field === "payer"
          ? nameOf(String(v))
          : `"${String(v)}"`;
  return (
    <div className="mt-3">
      <p className="text-[13px] font-bold uppercase text-[var(--sw-muted)]">History</p>
      <ul className="mt-1 space-y-1 text-[13px] text-[var(--sw-fg-2)]">
        {history.map((h) => (
          <li key={h.id}>
            <strong>{h.actorName}</strong> changed{" "}
            {h.changes
              .map((c) =>
                c.field === "split" || c.field === "notes" || c.field === "receipt"
                  ? FIELD_LABEL[c.field]
                  : `${FIELD_LABEL[c.field]} from ${fmt(c.field, c.from)} to ${fmt(c.field, c.to)}`,
              )
              .join(", ")}{" "}
            <span className="text-[var(--sw-muted)]">
              · {new Date(h.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
