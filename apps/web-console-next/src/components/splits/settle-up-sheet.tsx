"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { CURRENCIES } from "@/lib/splits-format";
import { SwAvatar, SwModal, SW_BTN, SW_BTN_GREY, SW_BTN_TEAL, SW_INPUT } from "./sw-ui";
import type {
  CreateSplitSettlementRequest,
  SettlementPaymentMethod,
} from "@saas/contracts/splits";
import { cn } from "@/lib/cn";

export interface SettleUpPrefill {
  groupId: string | null;
  fromUserId: string;
  fromName: string;
  toUserId: string;
  toName: string;
  currency: string;
  amountCents: number;
}

interface SettleUpSheetProps {
  prefill: SettleUpPrefill | null;
  onClose: () => void;
  onConfirm: (payload: CreateSplitSettlementRequest) => Promise<void>;
  /** When someone owes you: send them a payment request message. */
  onRequest?: (name: string, amountCents: number, currency: string) => void;
}

const PAYMENT_METHODS: Array<{ id: SettlementPaymentMethod; label: string; emoji: string }> = [
  { id: "cash", label: "Cash", emoji: "💵" },
  { id: "upi", label: "UPI", emoji: "📱" },
  { id: "venmo", label: "Venmo", emoji: "💸" },
  { id: "bank", label: "Bank", emoji: "🏦" },
  { id: "other", label: "Other", emoji: "✨" },
];

export function SettleUpSheet({ prefill, onClose, onConfirm, onRequest }: SettleUpSheetProps) {
  const [amountStr, setAmountStr] = React.useState("");
  const [method, setMethod] = React.useState<SettlementPaymentMethod>("upi");
  const [note, setNote] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [settled, setSettled] = React.useState(false);
  const [paidInFull, setPaidInFull] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (prefill) {
      setAmountStr((prefill.amountCents / 100).toFixed(2));
      setNote("");
      setSettled(false);
      setError(null);
    }
  }, [prefill]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefill) return;
    const cents = Math.round((Number.parseFloat(amountStr) || 0) * 100);
    if (cents <= 0) {
      setError("Enter a positive amount");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onConfirm({
        groupId: prefill.groupId,
        fromUserId: prefill.fromUserId,
        toUserId: prefill.toUserId,
        currency: prefill.currency,
        amountCents: cents,
        paymentMethod: method,
        note: note.trim() || null,
      });
      const full = cents >= prefill.amountCents;
      setPaidInFull(full);
      setSettled(true);
      try {
        navigator.vibrate?.(full ? [12, 60, 24] : 12);
      } catch {
        // vibration unsupported
      }
      setTimeout(() => {
        onClose();
      }, full ? 1600 : 950);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record payment");
    } finally {
      setSaving(false);
    }
  };

  const fromYou = prefill?.fromName === "You";
  const toYou = prefill?.toName === "You";
  const sentence = !prefill
    ? ""
    : fromYou
      ? `You paid ${prefill.toName}`
      : toYou
        ? `${prefill.fromName} paid you`
        : `${prefill.fromName} paid ${prefill.toName}`;
  const symbol = CURRENCIES.find((c) => c.code === prefill?.currency)?.symbol ?? "$";

  return (
    <SwModal
      open={!!prefill}
      onClose={onClose}
      formId="settle-form"
      title="Settle up"
      width={400}
      footer={
        <>
          <button type="button" onClick={onClose} className={cn(SW_BTN, SW_BTN_GREY)}>
            Cancel
          </button>
          <button
            type="submit"
            form="settle-form"
            disabled={saving || settled}
            className={cn(SW_BTN, SW_BTN_TEAL)}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      {prefill && (
        <form id="settle-form" onSubmit={handleSubmit} className="px-6 pb-5 pt-6 text-center">
          {settled ? (
            <motion.div
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="py-6"
            >
              {paidInFull ? (
                <>
                  <motion.div
                    initial={{ rotate: -20, scale: 0.4 }}
                    animate={{ rotate: 0, scale: 1 }}
                    transition={{ type: "spring", stiffness: 300, damping: 12 }}
                    className="text-[48px]"
                    aria-hidden
                  >
                    🎉
                  </motion.div>
                  <p className="mt-1 text-[20px] font-bold">
                    All square with {prefill.fromName === "You" ? prefill.toName : prefill.fromName}
                  </p>
                  <p className="text-[14px] text-[var(--sw-muted)]">Nobody owes anybody here.</p>
                </>
              ) : (
                <>
                  <CheckCircle2 className="mx-auto h-14 w-14 text-[var(--sw-pos)]" />
                  <p className="mt-2 text-[20px] font-bold">Payment recorded</p>
                </>
              )}
            </motion.div>
          ) : (
            <>
              <div className="flex items-center justify-center gap-4">
                <SwAvatar name={prefill.fromName} color={fromYou ? "#5bc5a7" : "#ff652f"} size={64} />
                <ArrowRight className="h-8 w-8 text-[var(--sw-pos)]" />
                <SwAvatar name={prefill.toName} color={toYou ? "#5bc5a7" : "#8a6dd1"} size={64} />
              </div>
              <p className="mt-4 text-[20px]">{sentence}</p>
              <div className="mx-auto mt-2 flex max-w-[220px] items-baseline justify-center gap-1">
                <span className="text-[24px] text-[var(--sw-muted)]">{symbol}</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  className={cn(SW_INPUT, "text-center text-[30px] font-bold tabular-nums")}
                />
              </div>
              <div className="mt-5 flex flex-wrap justify-center gap-1.5">
                {PAYMENT_METHODS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMethod(m.id)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-[14px]",
                      method === m.id
                        ? "border-[var(--sw-teal)] bg-[var(--sw-teal)] text-white"
                        : "border-[var(--sw-line-strong)] bg-[var(--sw-bg-2)] text-[var(--sw-fg)]",
                    )}
                  >
                    {m.emoji} {m.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Add a note"
                className={cn(SW_INPUT, "mt-4 text-center text-[14px]")}
              />
              {prefill.toName === "You" && onRequest && (
                <button
                  type="button"
                  onClick={() => onRequest(prefill.fromName, prefill.amountCents, prefill.currency)}
                  className="mt-4 text-[14px] text-[var(--sw-link)] hover:underline"
                >
                  Not paid yet? Send {prefill.fromName} a payment request
                </button>
              )}
              {error && (
                <p className="mt-3 rounded-[3px] border border-[var(--sw-err-line)] bg-[var(--sw-err-bg)] px-3 py-2 text-[14px] text-[var(--sw-err-fg)]">
                  {error}
                </p>
              )}
            </>
          )}
        </form>
      )}
    </SwModal>
  );
}
