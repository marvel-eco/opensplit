"use client";

/**
 * Account → Email (epic phone-sign-in, PS-6): add your email, once (OL-13). The
 * address only becomes yours once you type back the code sent to it, and from
 * then on this shows it and nothing else.
 */
import * as React from "react";
import type { OpenSplit } from "@saas/sdk";
import { wrap } from "@/lib/api";

const INPUT =
  "h-12 w-full rounded-xl border border-[var(--sw-line-strong)] bg-transparent px-4 text-[17px] outline-none placeholder:text-[var(--sw-muted)] focus:border-[var(--sw-accent)]";
const PRIMARY =
  "flex h-12 w-full items-center justify-center rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] transition-opacity disabled:opacity-40";

export function EmailSettings({
  client,
  current,
  loading,
  onSaved,
  onToast,
}: {
  client: OpenSplit;
  /** The account's email, or null when it has none. */
  current: string | null;
  /** The account isn't here yet, so whether it has an email isn't known. */
  loading: boolean;
  onSaved: () => void;
  onToast: (msg: string) => void;
}) {
  const [draft, setDraft] = React.useState("");
  const [ticket, setTicket] = React.useState<string | null>(null);
  const [sentTo, setSentTo] = React.useState("");
  const [debugCode, setDebugCode] = React.useState<string | null>(null);
  const [code, setCode] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [resendAt, setResendAt] = React.useState(0);
  const [now, setNow] = React.useState(() => Date.now());

  React.useEffect(() => {
    if (resendAt <= Date.now()) return;
    const t = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= resendAt) window.clearInterval(t);
    }, 1000);
    return () => window.clearInterval(t);
  }, [resendAt]);
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));

  const send = async () => {
    setBusy(true);
    setError(null);
    const r = await wrap(() => client.auth.startEmailVerification({ email: draft.trim() }));
    setBusy(false);
    if (!r.ok) {
      if (r.error.code === "rate_limited") {
        const secs = Number(r.error.details?.["retryAfterSeconds"]) || 30;
        setNow(Date.now());
        setResendAt(Date.now() + secs * 1000);
      }
      return setError(r.error.message);
    }
    setTicket(r.data.ticket);
    setSentTo(r.data.delivery.emailHint);
    setDebugCode(r.data.delivery.code ?? null);
    setCode("");
    setNow(Date.now());
    setResendAt(Date.now() + r.data.resendInSeconds * 1000);
  };

  const verify = async () => {
    if (!ticket) return;
    setBusy(true);
    setError(null);
    const r = await wrap(() => client.auth.completeEmailVerification({ ticket, code: code.trim() }));
    setBusy(false);
    if (!r.ok) {
      if (["too_many_attempts", "code_expired", "code_used", "invalid_ticket"].includes(r.error.code)) setCode("");
      return setError(r.error.message);
    }
    setTicket(null);
    setDraft("");
    onToast("Email added");
    onSaved();
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-[var(--sw-bg-2)] p-4">
        <p className="text-[13px] text-[var(--sw-muted)]">Your email</p>
        <p className="mt-1 text-[17px] font-bold">{current ?? (loading ? "…" : "Not added")}</p>
        <p className="mt-2 text-[13px] text-[var(--sw-muted)]">
          {current ? "You can also sign in with a code sent to it." : "Optional. With an email you can also sign in with a code sent to it. Once added, it can't be changed."}
        </p>
      </div>

      {current || loading ? null : !ticket ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void send();
          }}
        >
          <input
            type="email"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Email"
            autoComplete="email"
            className={INPUT}
          />
          {error && <p className="text-[15px] text-[var(--sw-err-fg)]">{error}</p>}
          <button type="submit" disabled={busy || wait > 0 || !/^\S+@\S+\.\S+$/.test(draft.trim())} className={PRIMARY}>
            {wait > 0 ? `Send code in ${wait}s` : "Send code"}
          </button>
        </form>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void verify();
          }}
        >
          <p className="text-[15px] text-[var(--sw-muted)]">
            We sent a code to <span className="font-bold text-[var(--sw-fg)]">{sentTo}</span>
          </p>
          <input
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\s/g, ""))}
            placeholder="123456"
            maxLength={6}
            className={`${INPUT} h-14 text-center text-[28px] font-bold tracking-[0.4em]`}
          />
          {debugCode && <p className="text-center text-[13px] text-[var(--sw-muted)]">Test code: {debugCode}</p>}
          {error && <p className="text-[15px] text-[var(--sw-err-fg)]">{error}</p>}
          <button type="submit" disabled={busy || code.length < 6} className={PRIMARY}>
            Confirm email
          </button>
          <div className="flex justify-between text-[15px] font-bold">
            <button type="button" onClick={() => setTicket(null)} className="text-[var(--sw-muted)]">
              Use another email
            </button>
            <button type="button" onClick={() => void send()} disabled={busy || wait > 0} className="text-[var(--sw-pos)] disabled:text-[var(--sw-muted)]">
              {wait > 0 ? `Resend in ${wait}s` : "Resend code"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
