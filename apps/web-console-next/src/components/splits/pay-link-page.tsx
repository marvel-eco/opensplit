"use client";

import * as React from "react";
import QRCode from "qrcode";
import { Check, Copy, Download } from "lucide-react";
import type { PublicSplitPaymentExpense, PublicSplitPaymentRequest, SplitExpenseCategory } from "@saas/contracts/splits";
import { createClient, wrap, type ApiErrorBody } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/cn";
import { formatCents } from "@/lib/splits-format";
import { deviceKind, upiLink } from "@/lib/upi";
import { QR_FIRST_UP_TO_CENTS, firstName, parseAmount, sumLines } from "@/lib/payment-request";
import { BrandMark } from "./brand-mark";
import { CategoryTile } from "./kit";
import { SW_BTN, SW_BTN_GREY, SW_BTN_MAIN, SW_GLOBAL_CSS } from "./sw-ui";

/**
 * A payment request's link, for someone with no account (PQ-2).
 *
 * It offers a QR code and a UPI ID, never a link that opens a payment app:
 * since September 2026 those apps are told to refuse a link that pays a person.
 */
type View =
  | { is: "loading" }
  | { is: "error"; error: ApiErrorBody; status: number }
  | { is: "ready"; data: PublicSplitPaymentRequest };

const BIG_BTN = "min-h-[50px] w-full text-[17px]";

export function PayLinkPage({ code }: { code: string }) {
  const { target } = useSession();
  // Without the signed-in person's token: the page is the same for everybody.
  const client = React.useMemo(() => createClient(target, null), [target]);
  const [view, setView] = React.useState<View>({ is: "loading" });
  // "See what Dev gets", from the person who shared it: it isn't an opening, and it can't answer.
  const [looking, setLooking] = React.useState(false);
  React.useEffect(() => setLooking(window.location.hash === "#see"), []);

  const load = React.useCallback(async () => {
    const res = await wrap(() => client.splits.readPayLink(code));
    setView((was) => (res.ok ? { is: "ready", data: res.data } : was.is === "ready" ? was : { is: "error", error: res.error, status: res.status }));
  }, [client, code]);

  React.useEffect(() => {
    void load();
    // Back from the payment app: show where it stands now.
    const again = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [load]);

  // "Dev has opened it" means a person saw it: the page has to be on screen for a moment.
  const unopened = view.is === "ready" && view.data.state === "sent" && !looking;
  React.useEffect(() => {
    if (!unopened) return;
    let timer: number | undefined;
    const arm = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === "visible" && window.location.hash !== "#see") timer = window.setTimeout(() => void wrap(() => client.splits.openPayLink(code)), 800);
    };
    arm();
    document.addEventListener("visibilitychange", arm);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", arm);
    };
  }, [unopened, client, code]);

  return (
    <div
      className="sw-root fixed inset-0 overflow-y-auto bg-[var(--sw-bg)] text-[var(--sw-fg)]"
      style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif' }}
    >
      <style>{SW_GLOBAL_CSS}</style>
      <main className="mx-auto flex min-h-full w-full max-w-[460px] flex-col px-5 pb-[max(28px,env(safe-area-inset-bottom))] pt-[max(20px,env(safe-area-inset-top))]">
        <p className="flex items-center justify-center gap-2 text-[15px] font-semibold text-[var(--sw-muted)]">
          <BrandMark size={24} /> SplitEco
        </p>
        {view.is === "loading" && <Loading />}
        {view.is === "error" && <Failed error={view.error} status={view.status} onRetry={() => (setView({ is: "loading" }), void load())} />}
        {view.is === "ready" && (
          <Request
            data={view.data}
            looking={looking}
            onAnswer={async (answer, amountCents) => {
              const res = await wrap(() => client.splits.answerPayLink(code, answer, amountCents === undefined ? {} : { amountCents }));
              if (!res.ok) return res.status === 0 ? "No connection. Nothing was sent, so try again." : res.error.message;
              setView({ is: "ready", data: res.data });
              document.querySelector(".sw-root")?.scrollTo({ top: 0 });
              return null;
            }}
          />
        )}
      </main>
    </div>
  );
}

function Loading() {
  return (
    <div className="mt-10 animate-pulse" role="status" aria-label="Loading">
      <div className="mx-auto h-5 w-44 rounded-full bg-[var(--sw-bg-3)]" />
      <div className="mx-auto mt-4 h-11 w-52 rounded-full bg-[var(--sw-bg-3)]" />
      <div className="mt-8 h-36 rounded-3xl bg-[var(--sw-bg-2)]" />
      <div className="mt-4 h-64 rounded-3xl bg-[var(--sw-bg-2)]" />
    </div>
  );
}

function Failed({ error, status, onRetry }: { error: ApiErrorBody; status: number; onRetry: () => void }) {
  const dead = status === 404 || status === 410;
  return (
    <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
      <h1 className="text-[24px] font-bold">{dead ? "This link doesn’t work any more" : "This didn’t load"}</h1>
      <p className="mt-2 text-[17px] text-[var(--sw-muted)]">
        {dead ? "Ask your friend to send you a new one." : status === 429 ? "Wait a minute, then try again." : status === 0 ? "Check your connection, then try again." : error.message}
      </p>
      {!dead && (
        <button type="button" onClick={onRetry} className={cn(SW_BTN, SW_BTN_GREY, "mt-6 min-h-11 px-6")}>
          Try again
        </button>
      )}
    </div>
  );
}

type Answer = "paid" | "received" | "not-received";

function Request({
  data,
  looking,
  onAnswer,
}: {
  data: PublicSplitPaymentRequest;
  looking: boolean;
  onAnswer: (a: Answer, amountCents?: number) => Promise<string | null>;
}) {
  const { kind, state, currency, amountCents, sum } = data;
  const from = firstName(data.fromName);
  const ask = kind === "ask";
  const open = state === "sent" || state === "opened";
  const settled = open && ask && amountCents === 0;
  const [busy, setBusy] = React.useState<Answer | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const answer = async (a: Answer, cents?: number) => {
    if (busy) return;
    setBusy(a);
    setError(null);
    setError(await onAnswer(a, cents));
    setBusy(null);
  };

  if (settled) return <Done title="You’re all settled up" text={`You don’t owe ${from} anything now.`} />;
  if (state === "confirmed") {
    return <Done title={ask ? `${from} got your ${formatCents(amountCents, currency)}` : `You got ${formatCents(amountCents, currency)}`} text={`It’s recorded between you and ${from}.`} />;
  }

  return (
    <>
      <header className="mt-8 text-center">
        <h1 className="text-[17px]">
          <b>{data.fromName}</b> {state === "said_paid" ? "will check your payment of" : ask ? "asks you for" : "says they sent you"}
          <span className="mt-1 block text-[44px] font-bold leading-tight tabular-nums">{formatCents(amountCents, currency)}</span>
        </h1>
        {state === "said_paid" && (
          <p className="mt-2 text-[17px]" role="status">
            Thanks. You can close this page: it clears once {from} sees the money.
          </p>
        )}
        {data.changed && (
          <p className="mt-2 text-[15px] text-[var(--sw-muted)]">
            The card said {formatCents(data.askedCents, currency)}. This is what you owe today.
          </p>
        )}
        {open && data.notYet && (
          <p className="mx-auto mt-4 rounded-2xl bg-[var(--sw-bg-2)] px-4 py-3 text-[15px]" role="status">
            {ask
              ? `${from} says your payment hasn’t arrived yet. Check it in your bank or UPI app, then tell ${from} again.`
              : `${from} knows it hasn’t arrived yet. Tap “Yes, it came” when it does.`}
          </p>
        )}
      </header>

      {sum && (
        <Panel label="How it adds up">
          <dl>
            {sumLines({ kind, amountCents, sum, from: data.fromName, to: data.toName, toYou: true }).map((l) => (
              <div key={l.label} className={cn("flex items-baseline justify-between gap-4 py-1 text-[17px]", l.total && "mt-2 border-t border-[var(--sw-line)] pt-3 font-bold")}>
                <dt>{l.label}</dt>
                <dd className="shrink-0 tabular-nums">{l.value}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}

      {ask && open && <PayWith data={data} />}

      {open && looking && (
        <p className="mt-6 rounded-2xl bg-[var(--sw-bg-2)] px-4 py-3 text-center text-[15px]" role="status">
          This is what {firstName(data.toName)} sees. Their buttons to answer are here.
        </p>
      )}
      {open && !looking && (
        <section className="mt-6">
          {ask ? (
            <Paid busy={busy === "paid"} currency={currency} onPaid={(cents) => void answer("paid", cents)} />
          ) : (
            <>
              <p className="text-center text-[17px] font-bold">Did it arrive?</p>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <button type="button" disabled={!!busy} onClick={() => void answer("not-received")} className={cn(SW_BTN, SW_BTN_GREY, BIG_BTN)}>
                  {busy === "not-received" ? "Sending…" : "Not yet"}
                </button>
                <button type="button" disabled={!!busy} onClick={() => void answer("received")} className={cn(SW_BTN, SW_BTN_MAIN, BIG_BTN)}>
                  {busy === "received" ? "Sending…" : "Yes, it came"}
                </button>
              </div>
            </>
          )}
          {error && (
            <p className="mt-3 text-center text-[15px] text-[var(--sw-err-fg)]" role="alert">
              {error}
            </p>
          )}
        </section>
      )}

      {data.expenses.length > 0 && (
        <section className="mt-8">
          <h2 className="px-1 text-[15px] font-semibold text-[var(--sw-muted)]">Every expense between you</h2>
          <ul>
            {data.expenses.map((e, i) => (
              <Expense key={i} e={e} currency={currency} from={from} ask={ask} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Panel({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section aria-label={label} className="mt-6 rounded-3xl bg-[var(--sw-bg-2)] px-5 py-4">
      {children}
    </section>
  );
}

function Done({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center py-16 text-center" role="status">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--sw-main)] text-[var(--sw-on-main)]">
        <Check className="h-8 w-8" aria-hidden />
      </span>
      <h1 className="mt-5 text-[24px] font-bold">{title}</h1>
      <p className="mt-2 text-[17px] text-[var(--sw-muted)]">{text}</p>
    </div>
  );
}

function PayWith({ data }: { data: PublicSplitPaymentRequest }) {
  const { upiId, amountCents, fromName, currency } = data;
  const from = firstName(fromName);
  const [qr, setQr] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const phone = React.useMemo(() => deviceKind() !== "desktop", []);

  React.useEffect(() => {
    setQr(null);
    if (!upiId) return;
    let live = true;
    // Only ever drawn as a code to scan. It is not offered as a link to tap.
    void QRCode.toDataURL(upiLink({ upiId, name: fromName, amountCents, note: "SplitEco" }), { margin: 2, width: 480, errorCorrectionLevel: "M" })
      .then((url) => live && setQr(url))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [upiId, fromName, amountCents]);

  if (!upiId) {
    return (
      <Panel label="Pay">
        <p className="text-[17px]">Pay {from} the way you usually do, then come back and tell them here.</p>
      </Panel>
    );
  }

  const small = amountCents <= QR_FIRST_UP_TO_CENTS;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(upiId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard here: the ID can still be selected by hand.
    }
  };
  const code = (
    <div key="code" className="mt-4 text-center">
      {qr ? (
        <img src={qr} alt={`UPI QR code to pay ${fromName} ${formatCents(amountCents, currency)}`} width={208} height={208} className="mx-auto rounded-2xl bg-white" />
      ) : (
        <div className="mx-auto h-[208px] w-[208px] animate-pulse rounded-2xl bg-[var(--sw-bg-3)]" />
      )}
      <p className="mt-2 text-[15px] text-[var(--sw-muted)]">
        {!phone
          ? "Scan it with any UPI app on your phone."
          : small
            ? "Save this picture and open it in your UPI app, or scan it from another phone."
            : "Scan it from another phone. Google Pay takes saved QR pictures only up to ₹2,000."}
      </p>
      {phone && small && qr && (
        <a href={qr} download="spliteco-upi-qr.png" className={cn(SW_BTN, SW_BTN_GREY, "mt-3 min-h-11 px-5 no-underline")}>
          <Download className="h-4 w-4" aria-hidden /> Save picture
        </a>
      )}
    </div>
  );
  const id = (
    <div key="id" className="mt-4 flex items-center gap-3 rounded-2xl bg-[var(--sw-bg)] py-1.5 pl-4 pr-1.5">
      <span className="min-w-0 flex-1 select-all break-all text-[17px] font-semibold">{upiId}</span>
      <button type="button" onClick={() => void copy()} aria-label={copied ? "Copied" : "Copy UPI ID"} className={cn(SW_BTN, SW_BTN_GREY, "min-h-11 shrink-0")}>
        {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />} {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
  return (
    <Panel label="Pay with UPI">
      <h2 className="text-[17px] font-bold">Pay with any UPI app</h2>
      {small ? [code, id] : [id, code]}
      <p className="mt-4 text-[15px] text-[var(--sw-muted)]">
        Your app should show the name <b className="text-[var(--sw-fg)]">{fromName}</b>. If it doesn’t, stop and ask {from}.
      </p>
    </Panel>
  );
}

function Paid({ busy, currency, onPaid }: { busy: boolean; currency: string; onPaid: (cents?: number) => void }) {
  const [other, setOther] = React.useState(false);
  const [text, setText] = React.useState("");
  const [wrong, setWrong] = React.useState(false);
  if (!other) {
    return (
      <>
        <button type="button" disabled={busy} onClick={() => onPaid()} className={cn(SW_BTN, SW_BTN_MAIN, BIG_BTN)}>
          {busy ? "Sending…" : "Yes, I’ve paid"}
        </button>
        <button type="button" disabled={busy} onClick={() => setOther(true)} className="mt-2 h-11 w-full text-[15px] font-bold">
          I paid a different amount
        </button>
      </>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const cents = parseAmount(text);
        setWrong(cents === null);
        if (cents !== null) onPaid(cents);
      }}
    >
      <label className="block text-[15px] font-bold" htmlFor="paid-amount">
        How much did you pay ({currency})?
      </label>
      <input
        id="paid-amount"
        autoFocus
        inputMode="decimal"
        autoComplete="off"
        value={text}
        onChange={(e) => (setText(e.target.value), setWrong(false))}
        aria-invalid={wrong}
        aria-describedby={wrong ? "paid-amount-error" : undefined}
        className="mt-2 h-[50px] w-full rounded-2xl border border-[var(--sw-line-strong)] bg-transparent px-4 text-[17px] tabular-nums outline-none focus:border-[var(--sw-accent)]"
      />
      {wrong && (
        <p id="paid-amount-error" className="mt-1 text-[15px] text-[var(--sw-err-fg)]" role="alert">
          Type an amount, like 450 or 450.50
        </p>
      )}
      <button type="submit" disabled={busy} className={cn(SW_BTN, SW_BTN_MAIN, BIG_BTN, "mt-3")}>
        {busy ? "Sending…" : "I’ve paid this"}
      </button>
      <button type="button" disabled={busy} onClick={() => setOther(false)} className="mt-2 h-11 w-full text-[15px] font-bold">
        Back
      </button>
    </form>
  );
}

function Expense({ e, currency, from, ask }: { e: PublicSplitPaymentExpense; currency: string; from: string; ask: boolean }) {
  const [y, m, d] = e.date.split("-").map(Number);
  const date = new Date(y!, m! - 1, d!).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return (
    <li className="flex items-center gap-3 border-b border-[var(--sw-line)] py-3 last:border-0">
      <CategoryTile category={e.category as SplitExpenseCategory} size={40} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[17px]">{e.description}</span>
        <span className="block text-[13px] text-[var(--sw-muted)]">
          {date} · {e.cents > 0 ? from : "You"} paid {formatCents(e.billCents, currency)}
          {e.splitBetween > 1 ? `, split ${e.splitBetween} ways` : ""}
          {e.groupName ? ` · ${e.groupName}` : ""}
        </span>
      </span>
      <span className="shrink-0 text-[17px] font-semibold tabular-nums">
        {/* The same direction as the sum above: what doesn't add to it comes off. */}
        {e.cents > 0 === ask ? "" : "− "}
        {formatCents(Math.abs(e.cents), currency)}
      </span>
    </li>
  );
}
