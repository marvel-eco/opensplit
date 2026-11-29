"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Banknote, Building2, Check, CircleEllipsis, Smartphone, Wallet, X } from "lucide-react";
import QRCode from "qrcode";
import { CURRENCIES, formatCents } from "@/lib/splits-format";
import { UPI_ID_RE, deviceKind, upiAppLinks, upiLink } from "@/lib/upi";
import { SwAvatar } from "./sw-ui";
import { ROUND_BTN } from "./kit";
import type { CreateSplitSettlementRequest, SettlementPaymentMethod } from "@saas/contracts/splits";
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
  /** The receiver's UPI ID, when you are paying someone who has one. */
  receiverUpiId?: string | null;
  /** Receiver has no account (friend/placeholder): you may add their UPI ID here. */
  onSaveReceiverUpi?: ((upiId: string) => Promise<void>) | null;
}

const METHODS: Array<{ id: SettlementPaymentMethod; label: string; Icon: typeof Wallet; color: string }> = [
  { id: "upi", label: "UPI", Icon: Smartphone, color: "#6d5bd0" },
  { id: "cash", label: "Cash", Icon: Banknote, color: "#1f8a6d" },
  { id: "bank", label: "Bank transfer", Icon: Building2, color: "#0a6fa3" },
  { id: "venmo", label: "Venmo", Icon: Wallet, color: "#3d95ce" },
  { id: "other", label: "Something else", Icon: CircleEllipsis, color: "#767676" },
];

const EASE = [0.2, 0.8, 0.2, 1] as const;
const LABEL = "px-1 pb-2 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";
const CARD = "overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]";

/** The money moving from one person to the other: dots flow along the line. */
function FlowLine() {
  return (
    <div className="relative mx-2 h-[3px] flex-1 overflow-hidden rounded-full bg-[var(--sw-bg-3)]" aria-hidden>
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="absolute top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-[var(--sw-teal)]"
          initial={{ left: "-8%", opacity: 0 }}
          animate={{ left: ["-8%", "104%"], opacity: [0, 1, 1, 0] }}
          transition={{ duration: 1.6, repeat: Infinity, delay: i * 0.53, ease: "easeInOut" }}
        />
      ))}
    </div>
  );
}

export function SettleUpSheet({
  prefill,
  onClose,
  onConfirm,
  onRequest,
  receiverUpiId = null,
  onSaveReceiverUpi = null,
}: SettleUpSheetProps) {
  const [openedUpi, setOpenedUpi] = React.useState(false);
  const [addingUpi, setAddingUpi] = React.useState(false);
  const [upiDraft, setUpiDraft] = React.useState("");
  const [upiErr, setUpiErr] = React.useState<string | null>(null);
  const device = React.useMemo(() => deviceKind(), []);
  const [qr, setQr] = React.useState<string | null>(null);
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
      setOpenedUpi(false);
      setAddingUpi(false);
      setUpiDraft("");
      setUpiErr(null);
      setMethod(prefill.currency === "INR" ? "upi" : "cash");
    }
  }, [prefill]);

  const cents = Math.round((Number.parseFloat(amountStr) || 0) * 100);
  const payingWithUpi = !!prefill && prefill.fromName === "You" && prefill.currency === "INR" && !!receiverUpiId;
  const upi =
    payingWithUpi && cents > 0 && method === "upi"
      ? { upiId: receiverUpiId!, name: prefill!.toName, amountCents: cents, note: "OpenSplit settle up" }
      : null;

  // Desktop: the payment link as a QR code to scan with a phone.
  React.useEffect(() => {
    if (!upi || device !== "desktop") {
      setQr(null);
      return;
    }
    let live = true;
    void QRCode.toDataURL(upiLink(upi), { margin: 1, width: 200, errorCorrectionLevel: "M" }).then((url) => {
      if (live) setQr(url);
    });
    return () => {
      live = false;
    };
  }, [upi?.upiId, upi?.amountCents, device]);

  const submit = async () => {
    if (!prefill || saving || settled) return;
    if (cents <= 0) {
      setError("Enter an amount above zero");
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
      setTimeout(onClose, full ? 1900 : 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record the payment");
    } finally {
      setSaving(false);
    }
  };

  const fromYou = prefill?.fromName === "You";
  const toYou = prefill?.toName === "You";
  const other = prefill ? (fromYou ? prefill.toName : prefill.fromName) : "";
  const symbol = CURRENCIES.find((c) => c.code === prefill?.currency)?.symbol ?? "$";
  const owed = prefill?.amountCents ?? 0;
  const left = owed - cents;
  const ready = cents > 0 && !saving && !settled;

  return (
    <AnimatePresence>
      {prefill && (
        <motion.div
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ duration: 0.32, ease: EASE }}
          className="fixed inset-0 z-[70] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
          role="dialog"
          aria-label="Settle up"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
            <button type="button" aria-label="Close" onClick={onClose} className={ROUND_BTN}>
              <X className="h-6 w-6" />
            </button>
            <h2 className="flex-1 text-center text-[20px] font-bold">Settle up</h2>
            <button
              type="button"
              aria-label="Record payment"
              disabled={!ready}
              onClick={() => void submit()}
              className={cn(ROUND_BTN, ready ? "text-[var(--sw-pos)]" : "opacity-40")}
            >
              {saving ? (
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
              ) : (
                <Check className="h-6 w-6" />
              )}
            </button>
          </header>

          <AnimatePresence mode="wait">
            {settled ? (
              <motion.div
                key="done"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex flex-1 flex-col items-center justify-center px-8 text-center"
              >
                <div className="relative">
                  {paidInFull &&
                    Array.from({ length: 10 }, (_, i) => {
                      const a = (i / 10) * Math.PI * 2;
                      return (
                        <motion.span
                          key={i}
                          className="absolute left-1/2 top-1/2 h-2 w-2 rounded-full"
                          style={{ background: ["#1f8a6d", "#ff7a45", "#6d5bd0", "#f5b400"][i % 4] }}
                          initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                          animate={{ x: Math.cos(a) * 90, y: Math.sin(a) * 90, opacity: 0, scale: 0.4 }}
                          transition={{ duration: 0.9, delay: 0.25, ease: "easeOut" }}
                        />
                      );
                    })}
                  <motion.div
                    initial={{ scale: 0.4 }}
                    animate={{ scale: 1 }}
                    transition={{ type: "spring", stiffness: 300, damping: 14 }}
                    className="flex h-24 w-24 items-center justify-center rounded-full bg-[var(--sw-teal)]"
                  >
                    <svg viewBox="0 0 48 48" className="h-12 w-12" aria-hidden>
                      <motion.path
                        d="M12 25 l8 8 l16 -18"
                        fill="none"
                        stroke="#fff"
                        strokeWidth="5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        initial={{ pathLength: 0 }}
                        animate={{ pathLength: 1 }}
                        transition={{ duration: 0.45, delay: 0.15 }}
                      />
                    </svg>
                  </motion.div>
                </div>
                <motion.p
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.35 }}
                  className="mt-6 text-[28px] font-bold"
                >
                  {paidInFull ? `All square with ${other}` : "Payment recorded"}
                </motion.p>
                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.5 }}
                  className="mt-1 text-[17px] text-[var(--sw-muted)]"
                >
                  {paidInFull
                    ? "Nobody owes anybody here."
                    : `${formatCents(Math.max(0, left), prefill.currency)} still to settle`}
                </motion.p>
              </motion.div>
            ) : (
              <motion.form
                key="form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit();
                }}
                exit={{ opacity: 0 }}
                className="mx-auto w-full max-w-[520px] min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+24px)] pt-6"
              >
                {/* Who pays whom */}
                <div className="flex items-center px-2">
                  <div className="flex w-20 flex-col items-center gap-1.5">
                    <SwAvatar name={prefill.fromName} color={fromYou ? "#1f8a6d" : "#ff7a45"} size={56} />
                    <span className="max-w-full truncate text-[15px] font-bold">{prefill.fromName}</span>
                  </div>
                  <FlowLine />
                  <div className="flex w-20 flex-col items-center gap-1.5">
                    <SwAvatar name={prefill.toName} color={toYou ? "#1f8a6d" : "#6d5bd0"} size={56} />
                    <span className="max-w-full truncate text-[15px] font-bold">{prefill.toName}</span>
                  </div>
                </div>

                {/* Amount */}
                <div className="mt-8 text-center">
                  <p className="text-[15px] text-[var(--sw-muted)]">
                    {fromYou ? `You pay ${prefill.toName}` : toYou ? `${prefill.fromName} pays you` : `${prefill.fromName} pays ${prefill.toName}`}
                  </p>
                  <label className="mt-1 inline-flex items-baseline justify-center gap-1">
                    <span className="text-[28px] font-bold text-[var(--sw-muted)]">{symbol}</span>
                    <input
                      inputMode="decimal"
                      value={amountStr}
                      onChange={(e) => setAmountStr(e.target.value.replace(/[^0-9.]/g, ""))}
                      aria-label="Amount"
                      size={Math.max(4, amountStr.length)}
                      className="bg-transparent text-center text-[44px] font-bold leading-none tabular-nums outline-none"
                    />
                  </label>
                  <p className="mt-2 text-[15px]">
                    {cents <= 0 ? (
                      <span className="text-[var(--sw-muted)]">Enter an amount</span>
                    ) : left <= 0 ? (
                      <span className="font-bold text-[var(--sw-pos)]">Settles everything ✓</span>
                    ) : (
                      <>
                        <span className="text-[var(--sw-muted)]">{formatCents(left, prefill.currency)} left after this · </span>
                        <button type="button" onClick={() => setAmountStr((owed / 100).toFixed(2))} className="font-bold text-[var(--sw-pos)]">
                          Pay all {formatCents(owed, prefill.currency)}
                        </button>
                      </>
                    )}
                  </p>
                  {/* How much of the debt this covers */}
                  <div className="mx-auto mt-3 h-1.5 max-w-[240px] overflow-hidden rounded-full bg-[var(--sw-bg-3)]">
                    <motion.div
                      className="h-full rounded-full bg-[var(--sw-teal)]"
                      animate={{ width: `${owed > 0 ? Math.min(100, Math.max(0, (cents / owed) * 100)) : 0}%` }}
                      transition={{ duration: 0.4, ease: EASE }}
                    />
                  </div>
                </div>

                {/* Method */}
                <p className={cn(LABEL, "pt-8")}>Paid with</p>
                <div className={CARD}>
                  {METHODS.map((m) => {
                    const on = method === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMethod(m.id)}
                        aria-pressed={on}
                        className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-left text-[17px] last:border-0"
                      >
                        <span className="flex h-8 w-8 items-center justify-center rounded-[9px] text-white" style={{ background: m.color }}>
                          <m.Icon className="h-5 w-5" />
                        </span>
                        <span className="flex-1">{m.label}</span>
                        <AnimatePresence>
                          {on && (
                            <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }}>
                              <Check className="h-5 w-5 text-[var(--sw-pos)]" />
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </button>
                    );
                  })}
                </div>

                {/* Pay now with UPI */}
                <AnimatePresence initial={false}>
                  {upi && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="mt-4 rounded-2xl border border-[var(--sw-line)] p-4 text-center">
                        {device === "desktop" ? (
                          <>
                            <p className="text-[17px] font-bold">Scan with any UPI app</p>
                            {qr ? (
                              <img src={qr} alt={`UPI QR code to pay ${prefill.toName}`} width={200} height={200} className="mx-auto mt-3 rounded-xl bg-white p-2" />
                            ) : (
                              <div className="mx-auto mt-3 h-[200px] w-[200px] animate-pulse rounded-xl bg-[var(--sw-bg-3)]" />
                            )}
                            <button type="button" onClick={() => setOpenedUpi(true)} className="mt-3 text-[15px] font-bold text-[var(--sw-pos)]">
                              I&rsquo;ve paid
                            </button>
                          </>
                        ) : device === "ios" ? (
                          <>
                            <p className="text-[15px] text-[var(--sw-muted)]">Pay {formatCents(cents, prefill.currency)} with</p>
                            <div className="mt-3 grid grid-cols-3 gap-2">
                              {upiAppLinks(upi).map((a) => (
                                <a
                                  key={a.app}
                                  href={a.href}
                                  onClick={() => setOpenedUpi(true)}
                                  className="rounded-xl bg-[var(--sw-bg-2)] py-3 text-[15px] font-bold"
                                >
                                  {a.app}
                                </a>
                              ))}
                            </div>
                          </>
                        ) : (
                          <a
                            href={upiLink(upi)}
                            onClick={() => setOpenedUpi(true)}
                            className="flex h-12 items-center justify-center rounded-full bg-[#6d5bd0] text-[17px] font-bold text-white"
                          >
                            Pay {formatCents(cents, prefill.currency)} with UPI
                          </a>
                        )}
                        <p className="mt-3 text-[13px] text-[var(--sw-muted)]">
                          To {receiverUpiId}. Your UPI app asks for your PIN; OpenSplit never sees it.
                        </p>
                        {openedUpi && (
                          <p className="mt-3 rounded-xl bg-[var(--sw-tint)] px-3 py-2 text-[15px] text-[var(--sw-pos)]" role="status">
                            Did it go through? Tap <strong>Record payment</strong> below.
                          </p>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {method === "upi" && !upi && fromYou && prefill.currency === "INR" && !receiverUpiId && (
                  <div className="mt-3 px-1 text-[15px]">
                    {onSaveReceiverUpi ? (
                      addingUpi ? (
                        <div className="flex items-center gap-2">
                          <input
                            autoFocus
                            value={upiDraft}
                            onChange={(e) => setUpiDraft(e.target.value)}
                            placeholder={`${prefill.toName.toLowerCase().split(" ")[0]}@okhdfcbank`}
                            aria-label={`${prefill.toName}'s UPI ID`}
                            autoCapitalize="none"
                            className="h-11 min-w-0 flex-1 rounded-xl border border-[var(--sw-line-strong)] bg-transparent px-3 outline-none focus:border-[var(--sw-teal)]"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const v = upiDraft.trim();
                              if (!UPI_ID_RE.test(v)) return setUpiErr("That doesn't look like a UPI ID (name@bank).");
                              try {
                                await onSaveReceiverUpi(v);
                                setAddingUpi(false);
                                setUpiErr(null);
                              } catch (err) {
                                setUpiErr(err instanceof Error ? err.message : "Could not save");
                              }
                            }}
                            className="h-11 rounded-full bg-[var(--sw-teal)] px-4 font-bold text-white"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <button type="button" onClick={() => setAddingUpi(true)} className="font-bold text-[var(--sw-pos)]">
                          + Add {prefill.toName}&rsquo;s UPI ID to pay in one tap
                        </button>
                      )
                    ) : (
                      <span className="text-[var(--sw-muted)]">Ask {prefill.toName} to add their UPI ID in OpenSplit to pay in one tap.</span>
                    )}
                    {upiErr && <p className="mt-1 text-[13px] text-[var(--sw-err-fg)]">{upiErr}</p>}
                  </div>
                )}

                {/* Note */}
                <p className={cn(LABEL, "pt-6")}>Note</p>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Add a note (optional)"
                  className="h-12 w-full rounded-2xl bg-[var(--sw-bg-2)] px-4 text-[17px] outline-none placeholder:text-[var(--sw-muted)]"
                />

                {error && <p className="pt-4 text-[15px] text-[var(--sw-err-fg)]">{error}</p>}

                <button
                  type="submit"
                  disabled={!ready}
                  className="mt-8 flex h-12 w-full items-center justify-center rounded-full bg-[var(--sw-teal)] text-[17px] font-bold text-white disabled:opacity-40"
                >
                  {saving ? "Recording…" : `Record ${cents > 0 ? formatCents(cents, prefill.currency) : "payment"}`}
                </button>
                {toYou && onRequest && (
                  <button
                    type="button"
                    onClick={() => onRequest(prefill.fromName, prefill.amountCents, prefill.currency)}
                    className="mt-3 h-11 w-full text-[15px] font-bold text-[var(--sw-pos)]"
                  >
                    Not paid yet? Remind {prefill.fromName}
                  </button>
                )}
              </motion.form>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
