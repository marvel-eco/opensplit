"use client";

import * as React from "react";
import type { OpenSplit } from "@saas/sdk";
import type { GetSplitPhoneResponse, SplitPhoneMethod, SplitPhoneNumber } from "@saas/contracts/splits";
import { maskPhone } from "@saas/contracts/splits";
import { prettyPhone, toE164 } from "@/lib/phone-countries";
import { AUTH_LINK, AUTH_PRIMARY, AuthError, AuthHeader, CodeField, EMPTY_PHONE, PhoneField, Spinner, type PhoneDraft } from "./auth-step";
import { SwitchKnob } from "./kit";
import { sendSmsCode, SmsError, type SmsCode } from "@/lib/firebase-sms";
import { useSmsCode } from "@/lib/use-sms-code";

const SMS_RESEND_S = 30;

function errText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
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
  gate = false,
}: {
  client: OpenSplit;
  orgId: string;
  onToast: (msg: string) => void;
  confirm: (title: string, body: string, action: string) => Promise<boolean>;
  /** The number on file changed (added, switched, removed). */
  onChange?: (phone: SplitPhoneNumber | null) => void;
  /** The "Verify your phone" step after signing in (PS-5): brings its own mark and titles. */
  gate?: boolean;
}) {
  const [state, setState] = React.useState<GetSplitPhoneResponse | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState<PhoneDraft>(EMPTY_PHONE);
  const draftE164 = toE164(draft.iso, draft.national);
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

  const send = async (e164 = numberRef.current || draftE164, method: SplitPhoneMethod | null = preferred) => {
    if (!e164) return setError("That doesn't look like a full mobile number. Check it and try again.");
    if (!method) return;
    numberRef.current = e164;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (method === "sms" && state?.firebase) {
        try {
          smsRef.current?.cancel();
          sms.start();
          smsRef.current = await sendSmsCode(state.firebase, e164);
          waiting(maskPhone(e164), "sms", SMS_RESEND_S);
        } catch (err) {
          sms.stop();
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
    sms.stop();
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
      setDraft(EMPTY_PHONE);
      onToast("Phone number verified");
    } catch (err) {
      setError(errText(err, "Couldn't check the code"));
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  // The Android app reads the code from the text itself, once the person allows it (MB-28).
  const sms = useSmsCode(!!sentTo && via === "sms" && !busy, (v) => {
    setCode(v);
    void verify(v);
  });

  if (!state) return <p className="text-center text-[15px] text-[var(--sw-muted)]">Loading…</p>;
  const phone = state.phone;

  // ── Waiting for the code ────────────────────────────────────────────────
  if (sentTo) {
    const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
    const changeNumber = () => {
      sms.stop();
      smsRef.current?.cancel();
      smsRef.current = null;
      setNotice(null);
      setError(null);
      setSentTo(null);
    };
    const number = numberRef.current ? prettyPhone(numberRef.current) : sentTo;
    const how = via === "sms" ? "by SMS" : "on WhatsApp";
    return (
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void verify();
        }}
      >
        {gate ? (
          <AuthHeader title="Enter the code" titleId="phone-gate-title" chip={{ text: number, label: `Change number, ${number}`, onClick: changeNumber }}>
            We sent a 6-digit code {how} to this number.
          </AuthHeader>
        ) : (
          <p className="text-center text-[17px] text-[var(--sw-fg-2)]">
            We sent a 6-digit code {how} to <span className="font-semibold text-[var(--sw-fg)]">{number}</span>.
          </p>
        )}
        {notice && <p className="rounded-xl bg-[var(--sw-note-bg)] px-3 py-2 text-center text-[15px] text-[var(--sw-note-fg)]">{notice}</p>}
        <CodeField
          ref={codeRef}
          value={code}
          onChange={setCode}
          onComplete={(v) => !busy && void verify(v)}
          label={via === "sms" ? "Code from the SMS" : "Code from WhatsApp"}
          disabled={busy}
        />
        {error && <AuthError>{error}</AuthError>}
        <button type="submit" disabled={busy || code.length !== 6} className={AUTH_PRIMARY}>
          {busy ? <Spinner /> : "Next"}
        </button>
        <div className="flex flex-col items-center">
          <button type="button" disabled={wait > 0 || busy} onClick={() => void send(numberRef.current, via)} className={AUTH_LINK}>
            {wait > 0 ? `Send a new code in ${wait}s` : "Send a new code"}
          </button>
          {via === "sms" && canWhatsApp && (
            <button type="button" disabled={busy} onClick={() => void send(numberRef.current, "whatsapp")} className={AUTH_LINK}>
              No SMS? Send the code on WhatsApp
            </button>
          )}
          {!gate && (
            <button type="button" onClick={changeNumber} className={AUTH_LINK}>
              Change number
            </button>
          )}
        </div>
      </form>
    );
  }

  // ── Your number ─────────────────────────────────────────────────────────
  if (phone && !editing) {
    return (
      <div className="flex flex-col gap-4">
        <div className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
          <div className="flex items-center gap-3 px-4 py-3">
            <span className="flex-1 text-[17px] font-semibold">{prettyPhone(phone.e164)}</span>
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
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void send();
      }}
    >
      {gate ? (
        <AuthHeader title="Verify your phone" titleId="phone-gate-title">
          Friends find you by your number, and you can sign in with it. We&apos;ll send a code {preferred === "whatsapp" ? "on WhatsApp" : "by SMS"}.
        </AuthHeader>
      ) : (
        <p className="text-center text-[17px] text-[var(--sw-fg-2)]">
          Add your number so friends who have it saved can find you. We&apos;ll send a code {preferred === "whatsapp" ? "on WhatsApp" : "by SMS"} to check
          it&apos;s yours.
        </p>
      )}
      {!state.available && (
        <p className="rounded-xl bg-[var(--sw-note-bg)] px-3 py-2 text-center text-[15px] text-[var(--sw-note-fg)]">
          Phone numbers can&apos;t be verified yet. Check back soon.
        </p>
      )}
      <PhoneField
        value={draft}
        disabled={busy}
        onChange={(v) => {
          setDraft(v);
          numberRef.current = "";
        }}
      />
      {error && <AuthError>{error}</AuthError>}
      <button type="submit" disabled={busy || !state.available || !draftE164} className={AUTH_PRIMARY}>
        {busy ? <Spinner /> : "Next"}
      </button>
      {phone && (
        <button type="button" onClick={() => setEditing(false)} className={AUTH_LINK}>
          Keep {prettyPhone(phone.e164)}
        </button>
      )}
    </form>
  );
}
