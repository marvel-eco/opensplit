"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, CheckCircle2, X } from "lucide-react";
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
}

const PAYMENT_METHODS: Array<{ id: SettlementPaymentMethod; label: string; emoji: string }> = [
  { id: "cash", label: "Cash", emoji: "💵" },
  { id: "upi", label: "UPI", emoji: "📱" },
  { id: "venmo", label: "Venmo", emoji: "💸" },
  { id: "bank", label: "Bank", emoji: "🏦" },
  { id: "other", label: "Other", emoji: "✨" },
];

export function SettleUpSheet({ prefill, onClose, onConfirm }: SettleUpSheetProps) {
  const [amountStr, setAmountStr] = React.useState("");
  const [method, setMethod] = React.useState<SettlementPaymentMethod>("upi");
  const [note, setNote] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [settled, setSettled] = React.useState(false);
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
      setSettled(true);
      setTimeout(() => {
        onClose();
      }, 950);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record payment");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {prefill && (
        <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 backdrop-blur-xs"
          />
          <motion.div
            initial={{ y: "100%", opacity: 0.7 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            className="relative z-10 w-full max-w-md overflow-hidden rounded-t-3xl border bg-background p-6 pb-safe shadow-2xl md:rounded-2xl"
          >
            {settled ? (
              <motion.div
                initial={{ scale: 0.7, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 420, damping: 22 }}
                className="flex flex-col items-center py-8 text-center"
              >
                <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-[#1CC29F]/15 text-[#1CC29F]">
                  <CheckCircle2 className="h-10 w-10" />
                </div>
                <h3 className="text-lg font-bold">Payment recorded!</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {prefill.fromName} paid {prefill.toName}
                </p>
              </motion.div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold">Record a payment</h2>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-full p-1 text-muted-foreground hover:bg-muted"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="flex items-center justify-center gap-4 rounded-2xl bg-secondary/60 py-4">
                  <div className="text-center">
                    <div className="mx-auto mb-1 flex h-11 w-11 items-center justify-center rounded-full bg-[#FF652F] text-sm font-bold text-white">
                      {prefill.fromName.slice(0, 2).toUpperCase()}
                    </div>
                    <p className="max-w-[90px] truncate text-xs font-semibold">{prefill.fromName}</p>
                  </div>
                  <ArrowRight className="h-5 w-5 text-[#1CC29F]" />
                  <div className="text-center">
                    <div className="mx-auto mb-1 flex h-11 w-11 items-center justify-center rounded-full bg-[#1CC29F] text-sm font-bold text-white">
                      {prefill.toName.slice(0, 2).toUpperCase()}
                    </div>
                    <p className="max-w-[90px] truncate text-xs font-semibold">{prefill.toName}</p>
                  </div>
                </div>

                <div className="flex items-center justify-center gap-2">
                  <span className="rounded-lg bg-secondary px-2.5 py-1.5 text-sm font-bold">
                    {prefill.currency}
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    className="w-40 border-b-2 border-[#1CC29F] bg-transparent text-center text-3xl font-bold tabular-nums outline-none"
                  />
                </div>

                <div className="flex flex-wrap justify-center gap-2">
                  {PAYMENT_METHODS.map((pm) => (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => setMethod(pm.id)}
                      className={cn(
                        "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition active:scale-95",
                        method === pm.id
                          ? "bg-[#1CC29F] text-white shadow-xs"
                          : "bg-secondary text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span>{pm.emoji}</span>
                      <span>{pm.label}</span>
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional note (e.g. UPI ref, cash at dinner)"
                  className="w-full rounded-xl border bg-background px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#1CC29F]"
                />

                {error && <p className="text-xs font-medium text-[#FF652F]">{error}</p>}

                <button
                  type="submit"
                  disabled={saving}
                  className="w-full rounded-2xl bg-[#1CC29F] py-3 text-sm font-bold text-white shadow-md transition active:scale-[0.98] disabled:opacity-50"
                >
                  {saving ? "Recording…" : "Confirm payment"}
                </button>
              </form>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
