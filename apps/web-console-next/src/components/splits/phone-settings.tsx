"use client";

import * as React from "react";
import type { OpenSplit } from "@saas/sdk";
import type { GetSplitPhoneResponse, SplitPhoneMethod, SplitPhoneNumber } from "@saas/contracts/splits";
import { maskPhone, normalizePhone } from "@saas/contracts/splits";
import { SwitchKnob } from "./kit";
import { sendSmsCode, SmsError, type SmsCode } from "@/lib/firebase-sms";

const SMS_RESEND_S = 30;

function errText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function pretty(e164: string): string {
  const m = e164.match(/^\+91(\d{5})(\d{5})$/);
  return m ? `+91 ${m[1]} ${m[2]}` : e164;
}

/**
 * Account → Phone number (epic mobile-apps, MB-11): add your number, prove
 * it with a 6-digit code, and choose whether friends can find you by it from
 * their phone's contacts. The code goes by Firebase SMS when the server has
 * Firebase configured (MB-14), else on WhatsApp; if the SMS can't be sent,
 * WhatsApp is tried instead.
 */
export function PhoneSettings({
  client,
  orgId,
  onToast,
  confirm,
  onChange,
}: {
  client: OpenSplit;
  orgId: string;
  onToast: (msg: string) => void;
  confirm: (title: string, body: string, action: string) => Promise<boolean>;
  /** The number on file changed (added, switched, removed). */
  onChange?: (phone: SplitPhoneNumber | null) => void;
}) {
  const [state, setState] = React.useState<GetSplitPhoneResponse | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [sentTo, setSentTo] = React.useState<string | null>(null);
  /** How the pending code was sent. */
  const [via, setVia] = React.useState<SplitPhoneMethod>("whatsapp");
  const [notice, setNotice] = React.useState<string | null>(null);
  const smsRef = React.useRef<SmsCode | null>(null);
  const numberRef = React.useRef<string>("");
  const [code, setCode] = React.useState("");
  const [resendAt, setResendAt] = React.useState(0);
  const [now, setNow] = React.useState(() => Date.now());
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const codeRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    let live = true;
    client.splits
      .getPhone(orgId)
      .then((r) => live && setState(r))
      .catch(() => live && setState({ phone: null, available: false, methods: [], firebase: null }));
    return () => {
      live = false;
      smsRef.current?.cancel();
    };
  }, [client, orgId]);

  React.useEffect(() => {
    if (!sentTo) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [sentTo]);

  const setPhone = (phone: SplitPhoneNumber | null) => {
    setState((s) => (s ? { ...s, phone } : { available: true, methods: [], firebase: null, phone }));
    onChange?.(phone);
  };

  const methods = state?.methods ?? [];
  const canWhatsApp = methods.includes("whatsapp");
  const preferred: SplitPhoneMethod | null = methods[0] ?? null;

  const waiting = (to: string, method: SplitPhoneMethod, resendS: number) => {
    setVia(method);
    setSentTo(to);
    setResendAt(Date.now() + resendS * 1000);
    setCode("");
    window.setTimeout(() => codeRef.current?.focus(), 50);
  };

  const sendWhatsApp = async (e164: string) => {
    smsRef.current?.cancel();
    smsRef.current = null;
    const r = await client.splits.startPhoneVerification(orgId, { phone: e164 });
    waiting(r.sentTo, "whatsapp", r.resendInSeconds);
  };

  const send = async (number = numberRef.current || draft, method: SplitPhoneMethod | null = preferred) => {
    const e164 = normalizePhone(number);
    if (!e164) return setError("Enter a mobile number, like 98765 43210 or +44 7700 900123.");
    if (!method) return;
    numberRef.current = e164;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (method === "sms" && state?.firebase) {
        try {
          smsRef.current?.cancel();
          smsRef.current = await sendSmsCode(state.firebase, e164);
          waiting(maskPhone(e164), "sms", SMS_RESEND_S);
        } catch (err) {
          // The SMS couldn't go out (Firebase, quota, network): WhatsApp is the backup.
          if (err instanceof SmsError && err.serviceFault && canWhatsApp) {
            await sendWhatsApp(e164);
            setNotice("Couldn't send an SMS, so we sent the code on WhatsApp instead.");
          } else {
            throw err;
          }
        }
      } else {
        await sendWhatsApp(e164);
      }
    } catch (err) {
      setError(errText(err, "Couldn't send the code"));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value = code) => {
    if (!/^\d{6}$/.test(value)) return;
    setBusy(true);
    setError(null);
    try {
      const r =
        via === "sms" && smsRef.current
          ? await client.splits.verifyPhoneSms(orgId, { idToken: await smsRef.current.confirm(value) })
          : await client.splits.verifyPhone(orgId, { code: value });
      smsRef.current = null;
      numberRef.current = "";
      setNotice(null);
      setPhone(r.phone);
      setSentTo(null);
      setEditing(false);
      setDraft("");
      onToast("Phone number verified");
    } catch (err) {
      setError(errText(err, "Couldn't check the code"));
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  if (!state) return <p className="text-[15px] text-[var(--sw-muted)]">Loading…</p>;
  const phone = state.phone;

  // ── Waiting for the code ────────────────────────────────────────────────
  if (sentTo) {
    const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
    return (
      <div className="flex flex-col gap-4">
        <p className="text-[17px] text-[var(--sw-fg-2)]">
          We sent a 6-digit code {via === "sms" ? "by SMS" : "on WhatsApp"} to <span className="font-semibold text-[var(--sw-fg)]">{sentTo}</span>.
        </p>
        {notice && <p className="rounded-xl bg-[var(--sw-note-bg)] px-3 py-2 text-[15px] text-[var(--sw-note-fg)]">{notice}</p>}
        <input
          ref={codeRef}
          value={code}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "").slice(0, 6);
            setCode(v);
            if (v.length === 6) void verify(v);
          }}
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-label={via === "sms" ? "Code from the SMS" : "Code from WhatsApp"}
          placeholder="••••••"
          className="w-full border-0 border-b-2 border-[var(--sw-line-strong)] bg-transparent pb-1 text-center text-[32px] tracking-[0.5em] focus:border-[var(--sw-accent)]"
        />
        {error && <p className="text-[15px] text-[var(--sw-err-fg)]">{error}</p>}
        <button
          type="button"
          disabled={busy || code.length !== 6}
          onClick={() => void verify()}
          className="h-12 rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] disabled:opacity-50"
        >
          {busy ? "Checking…" : "Verify"}
        </button>
        <div className="flex items-center justify-between text-[15px]">
          <button
            type="button"
            onClick={() => {
              smsRef.current?.cancel();
              smsRef.current = null;
              setNotice(null);
              setSentTo(null);
            }}
            className="text-[var(--sw-link)]"
          >
            Change number
          </button>
          <button type="button" disabled={wait > 0 || busy} onClick={() => void send(numberRef.current, via)} className="text-[var(--sw-link)] disabled:text-[var(--sw-muted)]">
            {wait > 0 ? `Resend in ${wait}s` : "Resend code"}
          </button>
        </div>
        {via === "sms" && canWhatsApp && (
          <button type="button" disabled={busy} onClick={() => void send(numberRef.current, "whatsapp")} className="text-[15px] text-[var(--sw-link)]">
            No SMS? Send the code on WhatsApp
          </button>
        )}
      </div>
    );
  }

  // ── Your number ─────────────────────────────────────────────────────────
  if (phone && !editing) {
    return (
      <div className="flex flex-col gap-4">
        <div className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
          <div className="flex items-center gap-3 px-4 py-3">
            <span className="flex-1 text-[17px] font-semibold">{pretty(phone.e164)}</span>
            <span className="rounded-full bg-[var(--sw-tint)] px-2.5 py-0.5 text-[13px] font-semibold text-[var(--sw-pos)]">Verified</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={phone.findable}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await client.splits.updatePhone(orgId, { findable: !phone.findable });
                setPhone(r.phone);
              } catch (err) {
                setError(errText(err, "Couldn't change that"));
              } finally {
                setBusy(false);
              }
            }}
            className="flex w-full items-center gap-3 border-t border-[var(--sw-line)] px-4 py-3 text-left"
          >
            <span className="flex-1">
              <span className="block text-[17px]">Let friends find me by this number</span>
              <span className="block text-[13px] text-[var(--sw-muted)]">People who have it in their contacts see you when adding people.</span>
            </span>
            <SwitchKnob on={phone.findable} disabled={busy} />
          </button>
        </div>
        {error && <p className="text-[15px] text-[var(--sw-err-fg)]">{error}</p>}
        <button type="button" onClick={() => setEditing(true)} className="text-[17px] text-[var(--sw-link)]">
          Change number
        </button>
        <button
          type="button"
          onClick={async () => {
            if (!(await confirm("Remove your phone number?", "Friends won't be able to find you by it any more.", "Remove"))) return;
            await client.splits.deletePhone(orgId).catch(() => undefined);
            setPhone(null);
            onToast("Phone number removed");
          }}
          className="text-[17px] text-[var(--sw-err-fg)]"
        >
          Remove my number
        </button>
        <p className="text-[13px] text-[var(--sw-muted)]">Only you see your number. Matching uses a scrambled copy of it.</p>
      </div>
    );
  }

  // ── Add a number ────────────────────────────────────────────────────────
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <p className="text-[17px] text-[var(--sw-fg-2)]">
        Add your number so friends who have it saved can find you on SplitEco. We&apos;ll send a code {preferred === "sms" ? "by SMS" : "on WhatsApp"} to check
        it&apos;s yours.
      </p>
      {!state.available && (
        <p className="rounded-xl bg-[var(--sw-note-bg)] px-3 py-2 text-[15px] text-[var(--sw-note-fg)]">
          Phone numbers can&apos;t be verified yet. Check back soon.
        </p>
      )}
      <label className="block">
        <span className="text-[15px] text-[var(--sw-muted)]">Mobile number</span>
        <input
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            numberRef.current = "";
          }}
          inputMode="tel"
          autoComplete="tel"
          placeholder="98765 43210"
          className="mt-1 w-full border-0 border-b-2 border-[var(--sw-line-strong)] bg-transparent pb-1 text-[22px] focus:border-[var(--sw-accent)]"
        />
        {normalizePhone(draft) && <span className="mt-1 block text-[13px] text-[var(--sw-muted)]">{maskPhone(normalizePhone(draft)!)}</span>}
      </label>
      {error && <p className="text-[15px] text-[var(--sw-err-fg)]">{error}</p>}
      <button
        type="submit"
        disabled={busy || !state.available || !normalizePhone(draft)}
        className={`flex h-12 items-center justify-center gap-2 rounded-full text-[17px] font-bold disabled:opacity-50 ${
          preferred === "sms" ? "bg-[var(--sw-main)] text-[var(--sw-on-main)]" : "bg-[#25d366] text-[#0b2e16]"
        }`}
      >
        {busy ? "Sending…" : preferred === "sms" ? "Send code by SMS" : "Send code on WhatsApp"}
      </button>
      {phone && (
        <button type="button" onClick={() => setEditing(false)} className="text-[17px] text-[var(--sw-link)]">
          Keep {pretty(phone.e164)}
        </button>
      )}
    </form>
  );
}
