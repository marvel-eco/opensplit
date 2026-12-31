"use client";

import * as React from "react";
import { Check, Copy, Download, MessageCircle, Share2 } from "lucide-react";
import type { CreateSplitPaymentRequestRequest, SplitPairSum, SplitPaymentRequest } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import { formatCents } from "@/lib/splits-format";
import { UPI_ID_RE } from "@/lib/upi";
import { firstName, parseAmount } from "@/lib/payment-request";
import { drawCard, payLinkUrl, shareText } from "@/lib/payment-card";
import { SW_BTN, SW_BTN_GREY, SW_BTN_MAIN, SwModal } from "./sw-ui";

/** Who the card is for. */
export interface ShareRequestTarget {
  userId: string;
  name: string;
  /** Start on this currency, when there are several. */
  currency?: string;
  /** Ask for this much, when that is less than everything between you. */
  amountCents?: number;
}

interface ShareRequestSheetProps {
  target: ShareRequestTarget | null;
  myName: string;
  myUpiId: string | null;
  onClose: () => void;
  loadSums: (userId: string) => Promise<SplitPairSum[]>;
  create: (body: CreateSplitPaymentRequestRequest) => Promise<SplitPaymentRequest>;
  /** Taken back: the share sheet was closed without sending anything. */
  cancel: (id: string) => Promise<void>;
  /** An open request to this person in this currency, whose link would be used again. */
  openRequest: (userId: string, currency: string) => SplitPaymentRequest | null;
  onSaveUpi: (upiId: string) => Promise<void>;
  onSent: (text: string) => void;
  errorText: (err: unknown) => string;
}

const plain = (cents: number) => (cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));

/**
 * Ask someone without an account to pay, or tell them you've paid (PQ-3). The
 * card is shown as it will go out. A browser that can share files hands the
 * picture and the link to the phone's own share sheet; others get WhatsApp
 * with the words, Copy link and Save picture, because a web page can't attach
 * a picture to WhatsApp itself.
 */
export function ShareRequestSheet({ target, ...rest }: ShareRequestSheetProps) {
  // Kept while the sheet closes, so its words don't vanish first.
  const [shown, setShown] = React.useState<ShareRequestTarget | null>(null);
  const [kind, setKind] = React.useState<"ask" | "sent">("ask");
  React.useEffect(() => {
    if (target) setShown(target);
  }, [target]);
  const who = target ?? shown;
  const name = who ? firstName(who.name) : "";
  return (
    <SwModal open={!!target} onClose={rest.onClose} title={kind === "ask" ? `Ask ${name} to pay` : `Tell ${name} you’ve paid`} width={440}>
      {who && <Body key={`${who.userId}|${who.currency ?? ""}|${who.amountCents ?? ""}`} target={who} onKind={setKind} {...rest} />}
    </SwModal>
  );
}

function Body({
  target,
  myName,
  myUpiId,
  loadSums,
  create,
  cancel,
  openRequest,
  onSaveUpi,
  onSent,
  onClose,
  errorText,
  onKind,
}: Omit<ShareRequestSheetProps, "target"> & { target: ShareRequestTarget; onKind: (k: "ask" | "sent") => void }) {
  const [sums, setSums] = React.useState<SplitPairSum[] | null>(null);
  const [currency, setCurrency] = React.useState<string | null>(null);
  const [text, setText] = React.useState("");
  const [picture, setPicture] = React.useState<{ url: string; file: File } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const running = React.useRef(false);
  const [error, setError] = React.useState<string | null>(null);
  /** Made, but the browser wanted a fresh tap before opening its share sheet. */
  const [ready, setReady] = React.useState<SplitPaymentRequest | null>(null);
  const [link, setLink] = React.useState<string | null>(null);
  const errRef = React.useRef(errorText);
  errRef.current = errorText;
  const at = React.useMemo(() => new Date(), []);

  const start = React.useCallback((s: SplitPairSum, askCents = Infinity) => {
    setCurrency(s.currency);
    setText(plain(s.balanceCents > 0 ? Math.min(s.balanceCents, askCents) : -s.balanceCents));
    setReady(null);
    setLink(null);
  }, []);
  const load = React.useCallback(async () => {
    setError(null);
    try {
      const list = await loadSums(target.userId);
      setSums(list);
      const first = list.find((s) => s.currency === target.currency) ?? list[0];
      if (first) start(first, first.currency === target.currency ? target.amountCents : undefined);
    } catch (err) {
      setError(errRef.current(err));
    }
    // `loadSums` is remade on each render of the app; the person is what matters.
  }, [target.userId, target.currency, target.amountCents, start]);
  React.useEffect(() => void load(), [load]);

  const sum = sums?.find((s) => s.currency === currency) ?? null;
  const kind = sum && sum.balanceCents < 0 ? "sent" : "ask";
  const whole = Math.abs(sum?.balanceCents ?? 0);
  const typed = parseAmount(text);
  const cents = typed !== null && typed <= whole ? typed : null;
  React.useEffect(() => onKind(kind), [kind, onKind]);

  // The picture follows the amount, a moment after the last key.
  React.useEffect(() => {
    if (!sum || cents === null) return;
    let live = true;
    const t = window.setTimeout(async () => {
      const blob = await drawCard({ kind, amountCents: cents, sum, from: myName, to: target.name, upiId: myUpiId, at });
      if (!live || !blob) return;
      const file = new File([blob], "spliteco-payment.png", { type: "image/png" });
      setPicture({ url: URL.createObjectURL(blob), file });
    }, 120);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [sum, cents, kind, myName, target.name, myUpiId, at]);
  React.useEffect(() => () => void (picture && URL.revokeObjectURL(picture.url)), [picture]);

  const canSharePicture =
    !!picture && typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [picture.file] });

  /** Make the request, or change the open one, and run `send` with its link. */
  const share = async (send: (r: SplitPaymentRequest, message: string, url: string) => Promise<"sent" | "tap again" | "closed">) => {
    if (running.current || !sum) return;
    if (cents === null) {
      setError(`Type an amount up to ${formatCents(whole, sum.currency)}`);
      return;
    }
    running.current = true;
    setBusy(true);
    setError(null);
    const before = openRequest(target.userId, sum.currency);
    try {
      const r = ready?.amountCents === cents ? ready : await create({ personUserId: target.userId, currency: sum.currency, amountCents: cents });
      const url = payLinkUrl(window.location.origin, r.code);
      const out = await send(r, shareText({ kind, amountCents: cents, currency: sum.currency, to: target.name }), url);
      if (out === "sent") {
        onSent(kind === "ask" ? `Request for ${formatCents(cents, sum.currency)} shared` : `Told ${firstName(target.name)} you’ve paid`);
        onClose();
      } else if (out === "tap again") {
        setReady(r);
      } else {
        // Nothing went out: take a new link back, and leave one they already have as it was.
        setReady(null);
        if (r.createdAt === r.sharedAt) await cancel(r.id).catch(() => undefined);
        else if (before && before.amountCents !== cents) {
          await create({ personUserId: target.userId, currency: sum.currency, amountCents: before.amountCents }).catch(() => undefined);
        }
      }
    } catch (err) {
      setError(errRef.current(err));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const sharePicture = () =>
    share(async (_r, message, url) => {
      try {
        // The link goes inside the words: some apps drop a separate address when there is a picture.
        await navigator.share({ files: [picture!.file], text: `${message}\n${url}` });
        return "sent";
      } catch (err) {
        return (err as Error).name === "NotAllowedError" ? "tap again" : "closed";
      }
    });

  const whatsApp = () => {
    // Opened now, during the tap: a window opened after waiting is blocked.
    const win = window.open("", "_blank");
    void share(async (_r, message, url) => {
      const to = `https://wa.me/?text=${encodeURIComponent(`${message}\n${url}`)}`;
      if (win) {
        win.opener = null;
        win.location.href = to;
      } else window.location.href = to;
      return "sent";
    }).then(() => {
      if (win && !win.closed && win.location.href === "about:blank") win.close();
    }, () => undefined);
  };

  const copyLink = () =>
    share(async (r, _message, url) => {
      try {
        await navigator.clipboard.writeText(url);
        return "sent";
      } catch {
        // Copying was refused: show the link to copy by hand.
        setLink(url);
        setReady(r);
        return "tap again";
      }
    });

  if (!sums) {
    return error ? (
      <div className="px-6 py-10 text-center">
        <p className="text-[17px]">{error}</p>
        <button type="button" onClick={() => void load()} className={cn(SW_BTN, SW_BTN_GREY, "mt-4 min-h-11 px-6")}>
          Try again
        </button>
      </div>
    ) : (
      <div className="px-5 pb-4 sm:px-6" role="status" aria-label="Loading">
        <div className="h-80 animate-pulse rounded-3xl bg-[var(--sw-bg-2)]" />
      </div>
    );
  }
  if (!sum) {
    return <p className="px-6 py-10 text-center text-[17px]">You and {firstName(target.name)} are settled up.</p>;
  }

  const tooMuch = typed !== null && typed > whole;
  return (
    <div className="px-5 pb-2 sm:px-6">
      {sums.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {sums.map((s) => (
            <button
              key={s.currency}
              type="button"
              aria-pressed={s.currency === currency}
              onClick={() => start(s)}
              className={cn(SW_BTN, s.currency === currency ? SW_BTN_MAIN : SW_BTN_GREY)}
            >
              {formatCents(Math.abs(s.balanceCents), s.currency)}
            </button>
          ))}
        </div>
      )}
      <div className="max-h-[44dvh] overflow-y-auto rounded-3xl border border-[var(--sw-line)] bg-white">
        {picture ? (
          <img src={picture.url} alt={`The card: ${formatCents(cents ?? whole, sum.currency)}, how it adds up${kind === "ask" && myUpiId ? ", a QR code and your UPI ID" : ""}`} className="block w-full" />
        ) : (
          <div className="h-80 animate-pulse bg-black/5" />
        )}
      </div>

      <label className="mt-4 block text-[15px] font-bold" htmlFor="request-amount">
        {kind === "ask" ? "Amount" : "Amount you sent"}
      </label>
      <input
        id="request-amount"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setReady(null);
          setLink(null);
          setError(null);
        }}
        aria-invalid={tooMuch}
        aria-describedby={tooMuch ? "request-amount-error" : undefined}
        className="mt-1.5 h-12 w-full rounded-2xl bg-[var(--sw-bg-2)] px-4 text-[17px] tabular-nums outline-none focus:ring-2 focus:ring-[var(--sw-accent)]"
      />
      {tooMuch && (
        <p id="request-amount-error" role="alert" className="mt-1 text-[15px] text-[var(--sw-err-fg)]">
          Up to {formatCents(whole, sum.currency)}, which is what’s owed
        </p>
      )}

      {kind === "ask" && sum.currency === "INR" && !myUpiId && <AddUpi name={firstName(target.name)} onSave={onSaveUpi} errorText={errorText} />}

      {error && (
        <p role="alert" className="mt-3 text-[15px] text-[var(--sw-err-fg)]">
          {error}
        </p>
      )}
      {ready && !link && (
        <p role="status" className="mt-3 text-[15px]">
          It’s ready. Tap Share once more to choose where to send it.
        </p>
      )}
      {link && (
        <p role="status" className="mt-3 select-all break-all rounded-2xl bg-[var(--sw-bg-2)] px-4 py-3 text-[15px]">
          {link}
        </p>
      )}

      {canSharePicture ? (
        <button type="button" disabled={busy || cents === null} onClick={() => void sharePicture()} className={cn(SW_BTN, SW_BTN_MAIN, "mt-4 min-h-12 w-full text-[17px]")}>
          <Share2 className="h-5 w-5" aria-hidden /> {busy ? "Opening…" : "Share"}
        </button>
      ) : (
        <button type="button" disabled={busy || cents === null} onClick={whatsApp} className={cn(SW_BTN, SW_BTN_MAIN, "mt-4 min-h-12 w-full text-[17px]")}>
          <MessageCircle className="h-5 w-5" aria-hidden /> {busy ? "Opening…" : "Send on WhatsApp"}
        </button>
      )}
      <div className="mt-3 grid grid-cols-2 gap-3">
        <button type="button" disabled={busy || cents === null} onClick={() => void copyLink()} className={cn(SW_BTN, SW_BTN_GREY, "min-h-11")}>
          <Copy className="h-4 w-4" aria-hidden /> Copy link
        </button>
        <a
          href={picture?.url}
          download="spliteco-payment.png"
          aria-disabled={!picture}
          className={cn(SW_BTN, SW_BTN_GREY, "min-h-11 no-underline", !picture && "pointer-events-none opacity-50")}
        >
          <Download className="h-4 w-4" aria-hidden /> Save picture
        </a>
      </div>
      <p className="mt-3 text-[13px] text-[var(--sw-muted)]">
        {canSharePicture ? "" : "WhatsApp gets the words and the link. To send the picture too, save it and attach it there. "}
        The link works for 60 days and shows only what’s between the two of you.
      </p>
    </div>
  );
}

function AddUpi({ name, onSave, errorText }: { name: string; onSave: (upiId: string) => Promise<void>; errorText: (err: unknown) => string }) {
  const [draft, setDraft] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  return (
    <form
      className="mt-4 rounded-2xl bg-[var(--sw-bg-2)] p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const v = draft.trim();
        if (!UPI_ID_RE.test(v)) return setError("Enter a UPI ID like name@okhdfcbank");
        setBusy(true);
        setError(null);
        try {
          await onSave(v);
        } catch (err) {
          setError(errorText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor="request-upi" className="block text-[15px]">
        <b>Add your UPI ID</b> so {name} can pay from the card. You can also share without it.
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id="request-upi"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="name@okhdfcbank"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          className="h-11 min-w-0 flex-1 rounded-xl border border-[var(--sw-line-strong)] bg-transparent px-3 text-[17px] outline-none focus:border-[var(--sw-accent)]"
        />
        <button type="submit" disabled={busy} className={cn(SW_BTN, SW_BTN_GREY, "min-h-11")}>
          <Check className="h-4 w-4" aria-hidden /> {busy ? "Saving…" : "Save"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-1 text-[15px] text-[var(--sw-err-fg)]">
          {error}
        </p>
      )}
    </form>
  );
}
