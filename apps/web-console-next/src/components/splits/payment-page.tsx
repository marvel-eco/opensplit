"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUp, Banknote, Calendar, ChevronLeft, MessageSquareText, Smartphone, Trash2, Users } from "lucide-react";
import type { SplitSettlement, SplitSettlementComment } from "@saas/contracts/splits";
import { formatCents } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import { SwAvatar } from "./sw-ui";
import { ROUND_BTN } from "./kit";

const EASE = [0.2, 0.8, 0.2, 1] as const;

/** A recorded payment, as its own page: who paid whom, the details, and its comments. */
export function PaymentPage({
  pay,
  me,
  nameOf,
  colorOf,
  groupName,
  comments,
  loadingComments,
  onBack,
  onDelete,
  onComment,
}: {
  pay: SplitSettlement | null;
  me: string;
  nameOf: (userId: string) => string;
  colorOf: (userId: string) => string;
  groupName: string | null;
  comments: SplitSettlementComment[];
  loadingComments: boolean;
  onBack: () => void;
  onDelete: (id: string) => void;
  onComment: (id: string, text: string) => Promise<void>;
}) {
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const endRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    setText("");
  }, [pay?.id]);
  React.useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [comments.length]);

  const send = async () => {
    if (!pay || !text.trim() || busy) return;
    setBusy(true);
    try {
      await onComment(pay.id, text.trim());
      setText("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {pay && (
        <motion.div
          key={pay.id}
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ duration: 0.28, ease: EASE }}
          className="fixed inset-0 z-[60] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
          role="dialog"
          aria-label="Payment"
        >
          {(() => {
            const fromMe = pay.fromUserId === me;
            const toMe = pay.toUserId === me;
            const from = fromMe ? "You" : nameOf(pay.fromUserId);
            const to = toMe ? "you" : nameOf(pay.toUserId);
            const when = new Date(pay.settledAt);
            const MethodIcon = pay.paymentMethod === "upi" ? Smartphone : Banknote;
            const method = pay.paymentMethod === "upi" ? "UPI" : pay.paymentMethod === "cash" ? "Cash" : pay.paymentMethod.charAt(0).toUpperCase() + pay.paymentMethod.slice(1);
            const tone = fromMe ? "text-[var(--sw-pos)]" : toMe ? "text-[var(--sw-neg)]" : "";
            return (
              <>
                <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
                  <button type="button" aria-label="Back" onClick={onBack} className={ROUND_BTN}>
                    <ChevronLeft className="h-6 w-6" />
                  </button>
                  <h2 className="flex-1 text-[20px] font-bold">Payment</h2>
                  <button type="button" aria-label="Delete payment" onClick={() => onDelete(pay.id)} className={ROUND_BTN}>
                    <Trash2 className="h-5 w-5" />
                  </button>
                </header>

                <div className="mx-auto w-full max-w-[560px] min-h-0 flex-1 overflow-y-auto px-4 pb-6">
                  {/* Hero */}
                  <div className="flex flex-col items-center pt-8 text-center">
                    <div className="flex items-center">
                      <SwAvatar name={from} color={colorOf(pay.fromUserId)} size={56} />
                      <div className="relative mx-3 h-[3px] w-20 overflow-hidden rounded-full bg-[var(--sw-bg-3)]" aria-hidden>
                        <motion.span
                          className="absolute inset-y-0 left-0 rounded-full bg-[var(--sw-mark)]"
                          initial={{ width: 0 }}
                          animate={{ width: "100%" }}
                          transition={{ duration: 0.7, delay: 0.2, ease: EASE }}
                        />
                      </div>
                      <SwAvatar name={to} color={colorOf(pay.toUserId)} size={56} />
                    </div>
                    <motion.p
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.3, delay: 0.1 }}
                      className={cn("mt-5 text-[44px] font-bold leading-none tracking-[-0.02em] tabular-nums", tone)}
                    >
                      {formatCents(pay.amountCents, pay.currency)}
                    </motion.p>
                    <p className="mt-2 text-[17px]">
                      <span className="font-bold">{from}</span> paid <span className="font-bold">{to}</span>
                    </p>
                    {(fromMe || toMe) && (
                      <p className="mt-1 text-[13px] text-[var(--sw-muted)]">
                        {fromMe ? "Your balance went down by this much" : "You received this"}
                      </p>
                    )}
                  </div>

                  {/* Details */}
                  <div className="mt-8 overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
                    <div className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3">
                      <span className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-[var(--sw-bg-3)] text-[var(--sw-fg)]"><MethodIcon className="h-4 w-4" /></span>
                      <span className="flex-1 text-[15px] text-[var(--sw-muted)]">Paid with</span>
                      <span className="text-[17px]">{method}</span>
                    </div>
                    <div className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 last:border-0">
                      <span className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-[var(--sw-bg-3)] text-[var(--sw-fg)]"><Calendar className="h-4 w-4" /></span>
                      <span className="flex-1 text-[15px] text-[var(--sw-muted)]">Date</span>
                      <span className="text-[17px]">{when.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
                    </div>
                    {groupName && (
                      <div className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 last:border-0">
                        <span className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-[var(--sw-bg-3)] text-[var(--sw-fg)]"><Users className="h-4 w-4" /></span>
                        <span className="flex-1 text-[15px] text-[var(--sw-muted)]">Group</span>
                        <span className="max-w-[55%] truncate text-[17px]">{groupName}</span>
                      </div>
                    )}
                    {pay.note && (
                      <div className="flex items-start gap-3 px-4 py-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--sw-bg-3)] text-[var(--sw-fg)]"><MessageSquareText className="h-4 w-4" /></span>
                        <span className="flex-1 text-[15px] text-[var(--sw-muted)]">Note</span>
                        <span className="max-w-[60%] text-right text-[17px]">{pay.note}</span>
                      </div>
                    )}
                  </div>

                  {/* Comments */}
                  <p className="px-1 pb-2 pt-7 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">Comments</p>
                  {loadingComments ? (
                    <p className="px-1 text-[15px] text-[var(--sw-muted)]">Loading…</p>
                  ) : comments.length === 0 ? (
                    <p className="rounded-2xl bg-[var(--sw-bg-2)] px-4 py-6 text-center text-[15px] text-[var(--sw-muted)]">
                      No comments yet. Say thanks, or ask about it.
                    </p>
                  ) : (
                    <ul className="space-y-3">
                      {comments.map((c) => {
                        const mine = c.authorUserId === me;
                        return (
                          <motion.li
                            key={c.id}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            className={cn("flex gap-2", mine && "flex-row-reverse")}
                          >
                            {!mine && <SwAvatar name={c.authorName} color={colorOf(c.authorUserId)} size={28} />}
                            <div className={cn("max-w-[78%]", mine && "text-right")}>
                              <div
                                className={cn(
                                  "inline-block rounded-2xl px-3.5 py-2 text-left text-[15px]",
                                  mine ? "rounded-br-md bg-[var(--sw-main)] text-[var(--sw-on-main)]" : "rounded-bl-md bg-[var(--sw-bg-2)]",
                                )}
                              >
                                {c.body}
                              </div>
                              <p className="mt-1 px-1 text-[12px] text-[var(--sw-muted)]">
                                {mine ? "You" : c.authorName} · {new Date(c.createdAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                              </p>
                            </div>
                          </motion.li>
                        );
                      })}
                    </ul>
                  )}
                  <div ref={endRef} />
                </div>

                {/* Composer, pinned */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send();
                  }}
                  className="shrink-0 border-t border-[var(--sw-line)] bg-[var(--sw-bg)] px-4 pb-[max(10px,env(safe-area-inset-bottom))] pt-2.5"
                >
                  <div className="mx-auto flex max-w-[560px] items-center gap-2">
                    <input
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      placeholder="Add a comment"
                      aria-label="Add a comment"
                      className="h-11 min-w-0 flex-1 rounded-full bg-[var(--sw-bg-2)] px-4 text-[17px] outline-none placeholder:text-[var(--sw-muted)]"
                    />
                    <button
                      type="submit"
                      aria-label="Send"
                      disabled={!text.trim() || busy}
                      className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--sw-main)] text-[var(--sw-on-main)] disabled:opacity-40"
                    >
                      {busy ? (
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                      ) : (
                        <ArrowUp className="h-5 w-5" />
                      )}
                    </button>
                  </div>
                </form>
              </>
            );
          })()}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
