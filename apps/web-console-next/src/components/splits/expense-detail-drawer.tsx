"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { MessageSquare, Send, Trash2, X } from "lucide-react";
import type { SplitComment, SplitExpense } from "@saas/contracts/splits";
import { CATEGORY_META, formatCents } from "@/lib/splits-format";

interface ExpenseDetailDrawerProps {
  expense: SplitExpense | null;
  memberNames: Map<string, string>;
  comments: SplitComment[];
  loadingComments: boolean;
  onClose: () => void;
  onAddComment: (expenseId: string, body: string) => Promise<void>;
  onDeleteExpense: (expenseId: string) => Promise<void>;
}

export function ExpenseDetailDrawer({
  expense,
  memberNames,
  comments,
  loadingComments,
  onClose,
  onAddComment,
  onDeleteExpense,
}: ExpenseDetailDrawerProps) {
  const [commentText, setCommentText] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expense || !commentText.trim()) return;
    setSending(true);
    try {
      await onAddComment(expense.id, commentText.trim());
      setCommentText("");
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async () => {
    if (!expense) return;
    setDeleting(true);
    try {
      await onDeleteExpense(expense.id);
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  const nameOf = (uid: string) => memberNames.get(uid) ?? uid.slice(0, 8);

  return (
    <AnimatePresence>
      {expense && (
        <div className="fixed inset-0 z-50 flex items-end justify-end md:items-stretch">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
          />
          <motion.div
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
            className="relative z-10 flex h-[88dvh] w-full max-w-md flex-col rounded-t-3xl border-l bg-background shadow-2xl md:h-full md:rounded-none"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b px-5 py-4">
              <div className="flex items-center gap-3">
                <span
                  className={`flex h-10 w-10 items-center justify-center rounded-xl text-xl ${CATEGORY_META[expense.category].bg}`}
                >
                  {CATEGORY_META[expense.category].emoji}
                </span>
                <div>
                  <h3 className="text-base font-bold leading-tight">{expense.description}</h3>
                  <p className="text-xs text-muted-foreground">
                    {expense.expenseDate} · {expense.splitMethod} split
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className="rounded-full p-2 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
                  title="Delete expense"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-full p-2 text-muted-foreground transition hover:bg-muted"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              <div className="rounded-2xl bg-secondary/50 p-4 text-center">
                <p className="text-xs uppercase tracking-wider text-muted-foreground">Total</p>
                <p className="mt-1 text-3xl font-extrabold tabular-nums">
                  {formatCents(expense.amountCents, expense.currency)}
                </p>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Paid by
                </h4>
                {expense.payers.map((p) => (
                  <div
                    key={p.userId}
                    className="flex items-center justify-between rounded-xl border bg-card px-3.5 py-2.5 text-sm"
                  >
                    <span className="font-medium">{nameOf(p.userId)}</span>
                    <span className="font-bold tabular-nums text-[#1CC29F]">
                      {formatCents(p.paidCents, expense.currency)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Split breakdown
                </h4>
                {expense.shares.map((s) => (
                  <div
                    key={s.userId}
                    className="flex items-center justify-between rounded-xl border bg-card px-3.5 py-2.5 text-sm"
                  >
                    <span className="font-medium">{nameOf(s.userId)} owes</span>
                    <span className="font-semibold tabular-nums text-[#FF652F]">
                      {formatCents(s.owedCents, expense.currency)}
                    </span>
                  </div>
                ))}
              </div>

              {expense.notes && (
                <div className="rounded-xl border bg-card p-3.5 text-sm text-muted-foreground">
                  {expense.notes}
                </div>
              )}

              {/* Comments */}
              <div className="space-y-3 pt-2">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <MessageSquare className="h-3.5 w-3.5" /> Comments ({comments.length})
                </h4>
                {loadingComments ? (
                  <p className="text-xs text-muted-foreground">Loading comments…</p>
                ) : comments.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No comments yet. Start a note about this expense.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {comments.map((c) => (
                      <div key={c.id} className="rounded-xl bg-secondary/60 px-3.5 py-2.5 text-sm">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold">{c.authorName}</span>
                          <span className="text-muted-foreground">
                            {new Date(c.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                        <p className="mt-1 text-foreground/90">{c.body}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Comment composer */}
            <form
              onSubmit={handleSend}
              className="flex items-center gap-2 border-t bg-background px-4 py-3 pb-safe"
            >
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Add a comment…"
                className="flex-1 rounded-full border bg-secondary/40 px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1CC29F]"
              />
              <button
                type="submit"
                disabled={sending || !commentText.trim()}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#1CC29F] text-white transition active:scale-90 disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
