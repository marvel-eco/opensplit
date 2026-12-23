"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Banknote, Check, ExternalLink, Smartphone, Wallet, X } from "lucide-react";
import QRCode from "qrcode";
import { CURRENCIES, formatCents } from "@/lib/splits-format";
import { UPI_ID_RE, deviceKind, upiAppLinks, upiLink } from "@/lib/upi";
import { haptic, installedUpiApps, openUpiChooser, type InstalledUpiApp } from "@/lib/native";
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

const METHODS: Array<{ id: SettlementPaymentMethod; label: string; Icon: typeof Wallet }> = [
  { id: "upi", label: "UPI", Icon: Smartphone },
  { id: "cash", label: "Cash", Icon: Banknote },
];

const EASE = [0.2, 0.8, 0.2, 1] as const;

/** The money moving from one person to the other: dots flow along the line. */
function FlowLine() {
  return (
    <div className="relative mx-2 h-[3px] flex-1 overflow-hidden rounded-full bg-[var(--sw-bg-3)]" aria-hidden>
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="absolute top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-[var(--sw-mark)]"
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
  const [chooseApp, setChooseApp] = React.useState(false);
  /** MB-4: the UPI apps installed on this phone; null when the page cannot tell (keep today's sheet). */
  const [installed, setInstalled] = React.useState<InstalledUpiApp[] | null>(null);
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
      setChooseApp(false);
    }
  }, [prefill]);

  const cents = Math.round((Number.parseFloat(amountStr) || 0) * 100);
  const payingWithUpi = !!prefill && prefill.fromName === "You" && prefill.currency === "INR" && !!receiverUpiId;
  const upi =
    payingWithUpi && cents > 0 && method === "upi"
      ? { upiId: receiverUpiId!, name: prefill!.toName, amountCents: cents, note: "SplitEco settle up" }
      : null;

  // The phone app: ask which UPI apps are installed, so the sheet offers only those.
  React.useEffect(() => {
    if (!upi || device === "desktop") {
      setInstalled(null);
      return;
    }
    let live = true;
    void installedUpiApps(upiLink(upi), upiAppLinks(upi)).then((apps) => {
      if (live) setInstalled(apps);
    });
    return () => {
      live = false;
    };
  }, [upi?.upiId, upi?.amountCents, device]);

  /** What the "Pay with UPI" chooser lists. */
  const choices: Array<{ key: string; label: string; href?: string; onOpen?: () => void }> = !upi
    ? []
    : installed === null
      ? [...upiAppLinks(upi), { app: "Other UPI app", href: upiLink(upi) }].map((a) => ({ key: a.app, label: a.app, href: a.href }))
      : [
          ...installed.map((a, i) => ({ key: `${i}:${a.label}`, label: a.label, onOpen: a.open })),
          // Android keeps its own chooser as the fallback.
          ...(device === "android" ? [{ key: "other", label: "Other UPI app", onOpen: () => void openUpiChooser(upiLink(upi)) }] : []),
        ];
  /** The phone app knows the list: always choose in the sheet, never hand off blind. */
  const chooseInSheet = installed !== null || device === "ios";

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
      haptic(full ? "success" : "partial");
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
                          style={{ background: ["#8a5a00", "#c0506e", "#6d5bd0", "#3b6fb6"][i % 4] }}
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
                    className="flex h-24 w-24 items-center justify-center rounded-full bg-[var(--sw-main)]"
                  >
                    <svg viewBox="0 0 48 48" className="h-12 w-12" aria-hidden>
                      <motion.path
                        d="M12 25 l8 8 l16 -18"
                        fill="none"
                        stroke="var(--sw-on-main)"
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
                    <SwAvatar name={prefill.fromName} color={fromYou ? "#8a5a00" : "#c0506e"} size={56} />
                    <span className="max-w-full truncate text-[15px] font-bold">{prefill.fromName}</span>
                  </div>
                  <FlowLine />
                  <div className="flex w-20 flex-col items-center gap-1.5">
                    <SwAvatar name={prefill.toName} color={toYou ? "#8a5a00" : "#6d5bd0"} size={56} />
                    <span className="max-w-full truncate text-[15px] font-bold">{prefill.toName}</span>
                  </div>
                </div>

                {/* Amount */}
                <div className="mt-6 text-center">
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
                      className="h-full rounded-full bg-[var(--sw-mark)]"
                      animate={{ width: `${owed > 0 ? Math.min(100, Math.max(0, (cents / owed) * 100)) : 0}%` }}
                      transition={{ duration: 0.4, ease: EASE }}
                    />
                  </div>
                </div>

                {/* Method: UPI or cash */}
                <div className="relative mx-auto mt-8 grid max-w-[320px] grid-cols-2 rounded-full bg-[var(--sw-bg-2)] p-1">
                  {METHODS.map((m) => {
                    const on = method === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMethod(m.id)}
                        aria-pressed={on}
                        className={cn("relative flex h-10 items-center justify-center gap-2 rounded-full text-[15px] font-bold", on ? "text-[var(--sw-on-main)]" : "text-[var(--sw-muted)]")}
                      >
                        {on && (
                          <motion.span
                            layoutId="settleMethod"
                            transition={{ type: "spring", stiffness: 500, damping: 40 }}
                            className="absolute inset-0 rounded-full bg-[var(--sw-main)]"
                          />
                        )}
                        <m.Icon className="relative h-4 w-4" />
                        <span className="relative">{m.label}</span>
                      </button>
                    );
                  })}
                </div>

                {upi && device === "desktop" && (
                  <div className="mt-5 text-center">
                    {qr ? (
                      <img src={qr} alt={`UPI QR code to pay ${prefill.toName}`} width={180} height={180} className="mx-auto rounded-xl bg-white p-2" />
                    ) : (
                      <div className="mx-auto h-[180px] w-[180px] animate-pulse rounded-xl bg-[var(--sw-bg-3)]" />
                    )}
                    <p className="mt-2 text-[13px] text-[var(--sw-muted)]">Scan with any UPI app on your phone</p>
                  </div>
                )}
                {upi && device !== "desktop" && (
                  <p className="mt-4 text-center text-[13px] text-[var(--sw-muted)]">
                    To {receiverUpiId} · your UPI app asks for your PIN; SplitEco never sees it
                  </p>
                )}
                {openedUpi && (
                  <p className="mt-3 rounded-xl bg-[var(--sw-tint)] px-3 py-2 text-center text-[15px] text-[var(--sw-pos)]" role="status">
                    Paid? Tap <strong>Record</strong> to mark it settled.
                  </p>
                )}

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
                            className="h-11 min-w-0 flex-1 rounded-xl border border-[var(--sw-line-strong)] bg-transparent px-3 outline-none focus:border-[var(--sw-accent)]"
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
                            className="h-11 rounded-full bg-[var(--sw-main)] px-4 font-bold text-[var(--sw-on-main)]"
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
                      <span className="text-[var(--sw-muted)]">Ask {prefill.toName} to add their UPI ID in SplitEco to pay in one tap.</span>
                    )}
                    {upiErr && <p className="mt-1 text-[13px] text-[var(--sw-err-fg)]">{upiErr}</p>}
                  </div>
                )}

                {/* Note */}
                <div className="pt-6" />
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Add a note (optional)"
                  className="h-12 w-full rounded-2xl bg-[var(--sw-bg-2)] px-4 text-[17px] outline-none placeholder:text-[var(--sw-muted)]"
                />

                {error && <p className="pt-4 text-[15px] text-[var(--sw-err-fg)]">{error}</p>}

              </motion.form>
            )}
          </AnimatePresence>

          {!settled && (
            <div className="shrink-0 border-t border-[var(--sw-line)] bg-[var(--sw-bg)] px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
              <div className="mx-auto max-w-[520px]">
                <AnimatePresence>
                  {chooseApp && upi && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden"
                    >
                      {choices.length === 0 ? (
                        <p className="pb-3 text-center text-[15px] text-[var(--sw-muted)]">
                          No UPI app found on this phone. Pay another way, then record it below.
                        </p>
                      ) : (
                        <div className="grid grid-cols-2 gap-2 pb-3">
                          {choices.map((a) => {
                            const opened = () => {
                              setOpenedUpi(true);
                              setChooseApp(false);
                            };
                            const cls = "flex h-11 items-center justify-center truncate rounded-xl bg-[var(--sw-bg-2)] px-2 text-[15px] font-bold";
                            return a.href ? (
                              <a key={a.key} href={a.href} onClick={opened} className={cls}>
                                {a.label}
                              </a>
                            ) : (
                              <button
                                key={a.key}
                                type="button"
                                onClick={() => {
                                  a.onOpen?.();
                                  opened();
                                }}
                                className={cls}
                              >
                                {a.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
                {upi && device !== "desktop" && !openedUpi ? (
                  !chooseInSheet ? (
                    <a
                      href={upiLink(upi)}
                      onClick={() => setOpenedUpi(true)}
                      className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)]"
                    >
                      Pay {formatCents(cents, prefill.currency)} with UPI <ExternalLink className="h-4 w-4" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setChooseApp((v) => !v)}
                      className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)]"
                    >
                      Pay {formatCents(cents, prefill.currency)} with UPI <ExternalLink className="h-4 w-4" />
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    disabled={!ready}
                    onClick={() => void submit()}
                    className="flex h-12 w-full items-center justify-center rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] disabled:opacity-40"
                  >
                    {saving ? "Recording…" : `Record ${cents > 0 ? formatCents(cents, prefill.currency) : "payment"}`}
                  </button>
                )}
                {upi && device !== "desktop" && !openedUpi ? (
                  <button type="button" disabled={!ready} onClick={() => void submit()} className="mt-1 h-10 w-full text-[15px] font-bold text-[var(--sw-pos)] disabled:opacity-40">
                    Already paid? Just record it
                  </button>
                ) : toYou && onRequest ? (
                  <button
                    type="button"
                    onClick={() => onRequest(prefill.fromName, prefill.amountCents, prefill.currency)}
                    className="mt-1 h-10 w-full text-[15px] font-bold text-[var(--sw-pos)]"
                  >
                    Not paid yet? Remind {prefill.fromName}
                  </button>
                ) : null}
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
