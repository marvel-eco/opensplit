"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { ChevronLeft, Pencil, Send, Trash2 } from "lucide-react";
import type { SplitComment, SplitExpense } from "@saas/contracts/splits";
import { CATEGORY_META, formatCents } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import { SwAvatar, SW_BTN, SW_BTN_GREY, SW_BTN_ORANGE } from "./sw-ui";

interface ExpenseDetailInlineProps {
  expense: SplitExpense;
  memberNames: Map<string, string>;
  memberColors: Map<string, string>;
  comments: SplitComment[];
  loadingComments: boolean;
  onAddComment: (expenseId: string, body: string) => Promise<void>;
  onDeleteExpense: (expenseId: string) => Promise<void>;
  onEdit: () => void;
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
  loadingComments,
  onAddComment,
  onDeleteExpense,
  onEdit,
}: ExpenseDetailInlineProps) {
  const [commentText, setCommentText] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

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

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await onDeleteExpense(expense.id);
    } finally {
      setDeleting(false);
    }
  };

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
      className="overflow-hidden border-b border-[#ddd] bg-white"
    >
      <div className="flex gap-4 border-b border-[#eee] bg-[#fafafa] px-4 py-4 sm:pl-14">
        <div className="flex h-[74px] w-[74px] shrink-0 items-center justify-center rounded-[4px] border border-[#ddd] bg-white text-[38px]">
          {cat.emoji}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[16px]">{expense.description}</p>
          <p className="text-[24px] font-bold leading-tight">
            {formatCents(expense.amountCents, expense.currency)}
          </p>
          <p className="text-[12px] text-[var(--sw-muted)]">
            Added by {nameOf(expense.createdBy)} on {created}
          </p>
          <div className="mt-2 flex gap-1.5">
            <button
              type="button"
              onClick={onEdit}
              className={cn(SW_BTN, SW_BTN_ORANGE, "px-3 py-1 text-[13px]")}
            >
              Edit expense
            </button>
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className={cn(SW_BTN, SW_BTN_GREY, "px-3 py-1 text-[13px]")}
            >
              {deleting ? "Deleting…" : "Delete expense"}
            </button>
          </div>
        </div>
      </div>

      <div className="grid gap-4 px-4 py-4 sm:grid-cols-2 sm:pl-14">
        <ul className="space-y-2.5">
          {people.map((p) => (
            <li key={p.uid} className="flex items-center gap-2.5 text-[14px]">
              <SwAvatar name={nameOf(p.uid)} color={memberColors.get(p.uid) ?? "#5bc5a7"} size={30} />
              <span>
                <strong>{nameOf(p.uid)}</strong>
                {p.paid > 0 ? (
                  <>
                    {" "}paid <strong>{formatCents(p.paid, expense.currency)}</strong>
                    {p.owes > 0 && (
                      <>
                        {" "}and owes <strong>{formatCents(p.owes, expense.currency)}</strong>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    {" "}owes <strong>{formatCents(p.owes, expense.currency)}</strong>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>

        <div>
          <p className="border-b border-[#eee] pb-1 text-[12px] font-bold uppercase text-[var(--sw-muted)]">
            Notes and comments
          </p>
          {expense.notes && (
            <p className="mt-2 rounded-[3px] bg-[#fcf8e3] px-2.5 py-1.5 text-[13px] text-[#8a6d3b]">
              {expense.notes}
            </p>
          )}
          {expense.receiptUrl && (
            <a href={expense.receiptUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-[13px] text-[var(--sw-link)] hover:underline">
              🧾 View receipt
            </a>
          )}
          <div className="mt-2 space-y-2">
            {loadingComments ? (
              <p className="text-[12px] text-[var(--sw-muted)]">Loading…</p>
            ) : (
              comments.map((c) => (
                <div key={c.id} className="rounded-[3px] border border-[#eee] bg-[#f9f9f9] px-2.5 py-1.5 text-[13px]">
                  <p className="text-[12px]">
                    <strong>{c.authorName}</strong>{" "}
                    <span className="text-[var(--sw-muted)]">{new Date(c.createdAt).toLocaleDateString()}</span>
                  </p>
                  <p>{c.body}</p>
                </div>
              ))
            )}
          </div>
          <form onSubmit={handleSend} className="mt-2">
            <textarea
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Add a comment"
              rows={2}
              className="w-full rounded-[3px] border border-[#ccc] px-2 py-1.5 text-[13px] outline-none focus:border-[#5bc5a7]"
            />
            <div className="mt-1 text-right">
              <button
                type="submit"
                disabled={sending || !commentText.trim()}
                className={cn(SW_BTN, SW_BTN_ORANGE, "px-3 py-1 text-[13px]")}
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
  loadingComments,
  onBack,
  onAddComment,
  onDeleteExpense,
  onEdit,
}: ExpenseDetailInlineProps & { groupName: string | null; onBack: () => void }) {
  const [commentText, setCommentText] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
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
      className="fixed inset-0 z-[60] flex flex-col bg-white text-[#333]"
      style={{ fontFamily: "Lato, 'Helvetica Neue', Helvetica, Arial, sans-serif", colorScheme: "light" }}
    >
      <div className="flex h-[50px] shrink-0 items-center justify-between bg-[var(--sw-teal)] px-2 pt-safe text-white">
        <button type="button" onClick={onBack} aria-label="Back" className="flex items-center p-2">
          <ChevronLeft className="h-6 w-6" />
        </button>
        <div className="flex items-center">
          <button type="button" onClick={() => setConfirmDelete(true)} aria-label="Delete expense" className="p-2">
            <Trash2 className="h-5 w-5" />
          </button>
          <button type="button" onClick={onEdit} aria-label="Edit expense" className="p-2">
            <Pencil className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="flex gap-4 px-4 py-5">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[6px] border border-[#ddd] bg-[#f5f5f5] text-[34px]">
            {cat.emoji}
          </div>
          <div className="min-w-0">
            <p className="text-[18px] leading-tight">{expense.description}</p>
            <p className="text-[28px] font-bold leading-tight">{formatCents(expense.amountCents, expense.currency)}</p>
            <p className="text-[12px] text-[var(--sw-muted)]">
              Added by {nameOf(expense.createdBy)} on {created}
            </p>
            {groupName && (
              <span className="mt-1 inline-block rounded-[3px] bg-[#eee] px-1.5 text-[12px] text-[#666]">{groupName}</span>
            )}
          </div>
        </div>

        {confirmDelete && (
          <div className="mx-4 mb-3 space-y-2 rounded-[4px] border border-[#eed3d7] bg-[#f2dede] p-3 text-[14px] text-[#b94a48]">
            <p>Are you sure you want to delete this expense?</p>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => onDeleteExpense(expense.id)}
                className={cn(SW_BTN, SW_BTN_ORANGE, "px-3 py-1 text-[13px]")}
              >
                Delete
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className={cn(SW_BTN, SW_BTN_GREY, "px-3 py-1 text-[13px]")}>
                Cancel
              </button>
            </div>
          </div>
        )}

        <ul className="border-t border-[#eee] px-4 py-3">
          {people.map((p) => (
            <li key={p.uid} className="flex items-center gap-3 py-2 text-[15px]">
              <SwAvatar name={nameOf(p.uid)} color={memberColors.get(p.uid) ?? "#5bc5a7"} size={36} />
              <span>
                <strong>{nameOf(p.uid)}</strong>
                {p.paid > 0 ? (
                  <>
                    {" "}paid <strong>{formatCents(p.paid, expense.currency)}</strong>
                    {p.owes > 0 && <> and owe{nameOf(p.uid) === "You" ? "" : "s"} <strong>{formatCents(p.owes, expense.currency)}</strong></>}
                  </>
                ) : (
                  <> owe{nameOf(p.uid) === "You" ? "" : "s"} <strong>{formatCents(p.owes, expense.currency)}</strong></>
                )}
              </span>
            </li>
          ))}
        </ul>

        {expense.receiptUrl && (
          <a href={expense.receiptUrl} target="_blank" rel="noopener noreferrer" className="block border-t border-[#eee] px-4 py-3 text-[15px] text-[var(--sw-link)]">
            🧾 View receipt
          </a>
        )}
        {expense.notes && (
          <div className="border-t border-[#eee] px-4 py-3">
            <p className="text-[12px] font-bold uppercase text-[var(--sw-muted)]">Notes</p>
            <p className="mt-1 text-[14px]">{expense.notes}</p>
          </div>
        )}

        <div className="border-t border-[#eee] px-4 py-3">
          <p className="text-[12px] font-bold uppercase text-[var(--sw-muted)]">Comments</p>
          {loadingComments ? (
            <p className="mt-2 text-[13px] text-[var(--sw-muted)]">Loading…</p>
          ) : comments.length === 0 ? (
            <p className="mt-2 text-[13px] text-[var(--sw-muted)]">No comments yet.</p>
          ) : (
            comments.map((c) => (
              <div key={c.id} className="mt-2 rounded-[8px] bg-[#f2f2f2] px-3 py-2 text-[14px]">
                <p className="text-[12px]">
                  <strong>{c.authorName}</strong>{" "}
                  <span className="text-[var(--sw-muted)]">{new Date(c.createdAt).toLocaleDateString()}</span>
                </p>
                <p>{c.body}</p>
              </div>
            ))
          )}
        </div>
      </div>

      <form onSubmit={send} className="flex shrink-0 items-center gap-2 border-t border-[#ddd] bg-white px-3 py-2 pb-safe">
        <input
          value={commentText}
          onChange={(e) => setCommentText(e.target.value)}
          placeholder="Add a comment"
          className="min-w-0 flex-1 rounded-full border border-[#ccc] px-4 py-2 text-[15px] outline-none focus:border-[#5bc5a7]"
        />
        <button
          type="submit"
          disabled={sending || !commentText.trim()}
          aria-label="Send comment"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--sw-teal)] text-white disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </motion.div>
  );
}
