"use client";

import { detectInAppBrowser } from "@/lib/in-app-browser";
import * as React from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { useSession } from "@/lib/session";
import { resolvePostAuthDestination } from "@/lib/last-org";
import { wrap, createClient } from "@/lib/api";
import { UPI_ID_RE } from "@/lib/upi";
import { rememberReturnPath, takeReturnPath } from "@/lib/return-path";
import { isNative, nativeGoogleCard, nativeSignIn } from "@/lib/native";
import { SW_GLOBAL_CSS } from "@/components/splits/sw-ui";
import {
  AUTH_INPUT,
  AUTH_LINK,
  AUTH_PRIMARY,
  AUTH_SECONDARY,
  AuthCard,
  AuthError,
  AuthHeader,
  CodeField,
  EMPTY_PHONE,
  PhoneField,
  Spinner,
  type PhoneDraft,
} from "@/components/splits/auth-step";
import { prettyPhone, toE164 } from "@/lib/phone-countries";
import { GoogleSheetButton } from "@/components/splits/google-sheet-button";
import type { OAuthProviderInfo, PhoneMethodsResponse } from "@saas/contracts/auth";
import { sendSmsCode, SmsError, type SmsCode } from "@/lib/firebase-sms";
import { useSmsCode } from "@/lib/use-sms-code";

/**
 * SplitEco sign in / create account (epic phone-sign-in, PS-10): one centred
 * question per screen, and the first is your mobile number. There is no
 * "sign in or create account?" choice to get wrong: a number that has an
 * account signs in to it, a new one goes on to a name and an optional UPI ID.
 * Google, and an email code for accounts that have an email, are the other
 * ways in; a new Google account verifies a phone next (PS-5).
 */

type Step = "phone" | "phoneCode" | "email" | "code" | "name" | "upi";

const EASE = [0.2, 0.8, 0.2, 1] as const;

const GOOGLE = (
  <svg viewBox="0 0 18 18" aria-hidden="true" className="h-5 w-5">
    <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" />
    <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.02-3.7H.96v2.34A9 9 0 0 0 9 18z" />
    <path fill="#FBBC05" d="M3.98 10.72a5.4 5.4 0 0 1 0-3.44V4.94H.96a9 9 0 0 0 0 8.12l3.02-2.34z" />
    <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 9 0 9 9 0 0 0 .96 4.94l3.02 2.34C4.68 5.16 6.66 3.58 9 3.58z" />
  </svg>
);

/** Sign-in errors in plain words; the server's own message when it is already one. */
function friendlyLoginError(code: string, message: string): string {
  if (code === "network_error") return "Couldn't reach SplitEco. Check your connection and try again.";
  if (code === "internal_error") return "Something went wrong on our side. Please try again in a moment.";
  return message;
}

export default function LoginPage() {
  const router = useRouter();
  const { client, target, setToken } = useSession();
  const [step, setStep] = React.useState<Step>("phone");
  const [email, setEmail] = React.useState("");
  const [name, setName] = React.useState("");
  const [code, setCode] = React.useState("");
  const [upi, setUpi] = React.useState("");
  const [challengeId, setChallengeId] = React.useState<string | null>(null);
  const [emailHint, setEmailHint] = React.useState("");
  const [debugCode, setDebugCode] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [providers, setProviders] = React.useState<OAuthProviderInfo[]>([]);
  const [token, setLocalToken] = React.useState<string | null>(null);
  // Phone sign-in (PS-4): the number, the SMS on its way, and a proof waiting for a name.
  const [phone, setPhone] = React.useState<PhoneDraft>(EMPTY_PHONE);
  const e164 = toE164(phone.iso, phone.national);
  const [phoneMethods, setPhoneMethods] = React.useState<PhoneMethodsResponse | null>(null);
  const smsRef = React.useRef<SmsCode | null>(null);
  const [phoneProof, setPhoneProof] = React.useState<string | null>(null);
  const [noAccount, setNoAccount] = React.useState(false);
  // When another email code may be sent (ms), and a clock that ticks while we wait.
  const [resendAt, setResendAt] = React.useState(0);
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (resendAt <= Date.now()) return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      if (t >= resendAt) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendAt]);
  const resendWait = Math.max(0, Math.ceil((resendAt - nowMs) / 1000));

  // `/login?next=/connect?req=…`: come back there after signing in.
  React.useEffect(() => {
    rememberReturnPath(new URLSearchParams(window.location.search).get("next"));
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    wrap(() => client.auth.listOAuthProviders()).then((r) => {
      if (!cancelled && r.ok) setProviders(r.data.providers);
    });
    wrap(() => client.auth.phoneMethods()).then((r) => {
      if (!cancelled) setPhoneMethods(r.ok ? r.data : { sms: null, whatsapp: false });
    });
    return () => {
      cancelled = true;
    };
  }, [client]);

  const go = (s: Step) => {
    setError(null);
    setGoogleError(null);
    setNoAccount(false);
    setStep(s);
  };

  const sendPhoneCode = async () => {
    if (!e164) return setError("That doesn't look like a full mobile number. Check it and try again.");
    if (!phoneMethods?.sms) return setError("Phone codes aren't available right now. Please try again later.");
    setBusy(true);
    setError(null);
    try {
      smsRef.current?.cancel();
      sms.start();
      smsRef.current = await sendSmsCode(phoneMethods.sms, e164);
      setNowMs(Date.now());
      setResendAt(Date.now() + 30_000);
      setCode("");
      go("phoneCode");
    } catch (err) {
      sms.stop();
      setError(err instanceof SmsError ? err.message : "Couldn't send the code. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  /** Trade a proved number for a session, or for the name step when it has no account. */
  const phoneSignIn = async (idToken: string, withName?: string) => {
    const r = await wrap(() => client.auth.phoneSmsSignIn(withName ? { idToken, name: withName } : { idToken }));
    if (!r.ok) return setError(friendlyLoginError(r.error.code, r.error.message));
    if (r.data.status === "needs_name") {
      setPhoneProof(idToken);
      go("name");
      return;
    }
    setPhoneProof(null);
    setToken(r.data.token);
    setLocalToken(r.data.token);
    if (r.data.status === "created") go("upi");
    else await finish(r.data.token);
  };

  const verifyPhoneCode = async (value = code) => {
    if (!smsRef.current) return go("phone");
    sms.stop();
    setBusy(true);
    setError(null);
    try {
      const idToken = await smsRef.current.confirm(value);
      smsRef.current = null;
      await phoneSignIn(idToken);
    } catch (err) {
      setError(err instanceof SmsError ? err.message : "Couldn't check the code. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  // The Android app reads the code from the text itself, once the person allows it (MB-28).
  const sms = useSmsCode(step === "phoneCode" && !busy, (v) => {
    setCode(v);
    void verifyPhoneCode(v);
  });

  const google = providers.find((p) => p.id === "google");
  // A second tap used to start a second flow; now it's ignored until the page
  // unloads (or comes back from the bfcache).
  const [googleBusy, setGoogleBusy] = React.useState(false);
  // What went wrong with Google, shown by its button and not under the number.
  const [googleError, setGoogleError] = React.useState<string | null>(null);
  // Google's card refused: the browser is offered as a button, never opened by itself.
  const [googleFailed, setGoogleFailed] = React.useState(false);
  const [inApp, setInApp] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!isNative()) setInApp(detectInAppBrowser(navigator.userAgent));
    const reset = (e: PageTransitionEvent) => e.persisted && setGoogleBusy(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  // Google's in-page sign-in (bottom sheet / popup) wherever it can work: not
  // in the phone apps (they use the system sheet) and not in in-app browsers
  // (WhatsApp etc.), which fall back to the redirect button.
  const [gisFailed, setGisFailed] = React.useState(false);
  const [checkedUa, setCheckedUa] = React.useState(false);
  React.useEffect(() => setCheckedUa(true), []);
  const useSheet = checkedUa && !!google?.clientId && !isNative() && !inApp && !gisFailed;
  const signInWithIdToken = async (credential: string) => {
    setGoogleError(null);
    setGoogleBusy(true);
    const r = await wrap(() => client.auth.googleIdTokenSignIn(credential));
    setGoogleBusy(false);
    if (!r.ok) return setGoogleError(r.error.message || "Google sign-in didn't finish. Please try again.");
    setToken(r.data.token);
    void finish(r.data.token);
  };

  const startGoogle = async () => {
    if (googleBusy) return;
    if (!google) {
      setGoogleError("Google sign-in isn't switched on for this server yet. Use your mobile number for now.");
      return;
    }
    const startUrl = client.auth.oauthStartUrl("google", `${window.location.origin}/auth/callback`);
    if (!isNative()) {
      setGoogleBusy(true);
      window.location.href = startUrl;
      return;
    }
    // MB-26: Google's account card, over the app. Its ID token takes the same
    // path as the website's.
    if (google.clientId) {
      setGoogleError(null);
      setGoogleBusy(true);
      const card = await nativeGoogleCard(google.clientId);
      setGoogleBusy(false);
      if (card === "cancelled") return;
      if (card === "failed") {
        setGoogleFailed(true);
        return setGoogleError("Google couldn't sign you in here. Use your mobile number, or try Google in the browser.");
      }
      if (card !== "unavailable") return void signInWithIdToken(card.credential);
    }
    googleInBrowser();
  };

  // MB-3: Google refuses sign-in inside the app's web view, so the app runs
  // it in the system sheet and trades the returned code for the session.
  const googleInBrowser = () => {
    void nativeSignIn(client.auth.oauthStartUrl("google", `${window.location.origin}/auth/callback`)).then((r) => {
      if ("token" in r) {
        setToken(r.token);
        void finish(r.token);
      } else if (r.error !== "access_denied") {
        setGoogleError("Google sign-in didn't finish. Please try again.");
      }
    });
  };

  const finish = async (t: string) => {
    const back = takeReturnPath();
    router.push(back ?? (await resolvePostAuthDestination(createClient(target, t))));
  };

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    const r = await wrap(() => client.auth.loginStart({ email: email.trim() }));
    setBusy(false);
    if (!r.ok) {
      if (r.error.code === "rate_limited") {
        const secs = Number(r.error.details?.["retryAfterSeconds"]) || 30;
        setNowMs(Date.now());
        setResendAt(Date.now() + secs * 1000);
      }
      if (r.error.code === "no_account") setNoAccount(true);
      return setError(friendlyLoginError(r.error.code, r.error.message));
    }
    setNowMs(Date.now());
    setResendAt(Date.now() + (r.data.resendInSeconds ?? 30) * 1000);
    setChallengeId(r.data.challengeId);
    setEmailHint(r.data.delivery.emailHint);
    setDebugCode(r.data.delivery.code ?? null);
    setCode("");
    go("code");
  };

  const verify = async (value = code) => {
    if (!challengeId) return;
    setBusy(true);
    setError(null);
    const r = await wrap(() => client.auth.loginComplete({ challengeId, code: value }));
    if (!r.ok) {
      setBusy(false);
      // A code that can no longer work: clear it, so the next step is "Send a new code".
      if (["too_many_attempts", "code_expired", "code_used", "not_found"].includes(r.error.code)) setCode("");
      return setError(friendlyLoginError(r.error.code, r.error.message));
    }
    setToken(r.data.token);
    setLocalToken(r.data.token);
    const authed = createClient(target, r.data.token);
    const profile = await wrap(() => authed.auth.getProfile());
    setBusy(false);
    const current = profile.ok ? profile.data.user.displayName ?? "" : "";
    // New accounts (or ones with no real name yet) get the two setup steps.
    if (!current || current.includes("@")) {
      setName(name || (current.includes("@") ? "" : current));
      go("name");
    } else {
      await finish(r.data.token);
    }
  };

  const saveName = async () => {
    // Signing up by phone: the proof waits for the name, and the account is made now.
    if (phoneProof && !token) {
      setBusy(true);
      setError(null);
      await phoneSignIn(phoneProof, name.trim());
      setBusy(false);
      return;
    }
    if (!token) return;
    setBusy(true);
    const authed = createClient(target, token);
    const r = await wrap(() => authed.auth.updateProfile({ displayName: name.trim() }));
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    go("upi");
  };

  const saveUpi = async () => {
    if (!token) return;
    const id = upi.trim();
    if (!UPI_ID_RE.test(id)) return setError("That doesn't look like a UPI ID (like name@okhdfcbank).");
    setBusy(true);
    setError(null);
    const authed = createClient(target, token);
    const r = await wrap(async () => {
      const [{ user }, { organizations }] = await Promise.all([authed.auth.getProfile(), authed.organizations.list()]);
      const org = organizations[0];
      if (!org) throw new Error("Your account is still being set up. Add your UPI ID from Account later.");
      await authed.splits.setPaymentHandle(org.id, user.id, id);
    });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    await finish(token);
  };

  const resend = (send: () => Promise<void>) => (
    <button type="button" onClick={() => void send()} disabled={busy || resendWait > 0} className={AUTH_LINK}>
      {resendWait > 0 ? `Send a new code in ${resendWait}s` : "Send a new code"}
    </button>
  );

  const submit = () => {
    if (busy) return;
    if (step === "phone") void sendPhoneCode();
    else if (step === "phoneCode") void verifyPhoneCode();
    else if (step === "email") void sendCode();
    else if (step === "code") void verify();
    else if (step === "name") void saveName();
    else void saveUpi();
  };

  const ready =
    step === "phone"
      ? !!e164 && !!phoneMethods?.sms
      : step === "phoneCode" || step === "code"
        ? code.length === 6
        : step === "email"
          ? /^\S+@\S+\.\S+$/.test(email.trim()) && resendWait === 0
          : step === "name"
            ? !!name.trim()
            : !!upi.trim();

  const back: Partial<Record<Step, Step>> = { phoneCode: "phone", email: "phone", code: "email" };
  const backTo = back[step];

  return (
    <div
      className="sw-root fixed inset-0 overflow-y-auto bg-[var(--sw-bg)] text-[var(--sw-fg)]"
      style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif' }}
    >
      <style>{SW_GLOBAL_CSS}</style>
      <AuthCard
        onBack={backTo ? () => go(backTo) : undefined}
        footer={
          step === "phone" && (
            <>
              By continuing you agree to the <a href="/terms" className="underline">Terms</a> and{" "}
              <a href="/privacy" className="underline">Privacy policy</a>.
            </>
          )
        }
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.2, ease: EASE }}
          >
            <form
              className="flex flex-col gap-5"
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              {step === "phone" && (
                <>
                  <AuthHeader title="Sign in">Enter your mobile number. If you&apos;re new, we&apos;ll set up your account.</AuthHeader>
                  <PhoneField value={phone} onChange={setPhone} disabled={busy} />
                  {phoneMethods && !phoneMethods.sms && (
                    <p className="rounded-xl bg-[var(--sw-note-bg)] px-4 py-3 text-center text-[15px] text-[var(--sw-note-fg)]">
                      Phone codes aren&apos;t available right now. Use Google or your email instead.
                    </p>
                  )}
                </>
              )}

              {step === "phoneCode" && (
                <>
                  <AuthHeader
                    title="Enter the code"
                    chip={e164 ? { text: prettyPhone(e164), label: `Change number, ${prettyPhone(e164)}`, onClick: () => go("phone") } : undefined}
                  >
                    We texted a 6-digit code to this number.
                  </AuthHeader>
                  <CodeField value={code} onChange={setCode} onComplete={(v) => !busy && void verifyPhoneCode(v)} label="Code from the SMS" disabled={busy} />
                </>
              )}

              {step === "email" && (
                <>
                  <AuthHeader title="Sign in with email">For accounts that have an email. We&apos;ll send it a code.</AuthHeader>
                  <input
                    autoFocus
                    type="email"
                    aria-label="Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email"
                    autoComplete="email"
                    className={AUTH_INPUT}
                  />
                </>
              )}

              {step === "code" && (
                <>
                  <AuthHeader title="Check your email" chip={{ text: emailHint, label: `Change email, ${emailHint}`, onClick: () => go("email") }}>
                    We sent a 6-digit code. It works for 10 minutes.
                  </AuthHeader>
                  <CodeField value={code} onChange={setCode} onComplete={(v) => !busy && void verify(v)} label="Code from the email" disabled={busy} />
                  {debugCode && <p className="text-center text-[13px] text-[var(--sw-muted)]">Test code: {debugCode}</p>}
                </>
              )}

              {step === "name" && (
                <>
                  <AuthHeader title="What's your name?">This is how friends see you in groups and expenses.</AuthHeader>
                  <input
                    autoFocus
                    aria-label="Your name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    autoComplete="name"
                    maxLength={80}
                    className={AUTH_INPUT}
                  />
                </>
              )}

              {step === "upi" && (
                <>
                  <AuthHeader title="Add your UPI ID">Friends who owe you can then pay in one tap. Only people in your groups see it.</AuthHeader>
                  <input
                    autoFocus
                    aria-label="UPI ID"
                    value={upi}
                    onChange={(e) => setUpi(e.target.value)}
                    placeholder="yourname@okhdfcbank"
                    autoCapitalize="none"
                    autoCorrect="off"
                    className={AUTH_INPUT}
                  />
                </>
              )}

              {error && <AuthError>{error}</AuthError>}
              {noAccount && (
                <button type="button" onClick={() => go("phone")} className={AUTH_LINK}>
                  Use your mobile number
                </button>
              )}

              <button type="submit" disabled={busy || !ready} className={AUTH_PRIMARY}>
                {busy ? <Spinner /> : step === "email" && resendWait > 0 ? `Next in ${resendWait}s` : step === "upi" ? "Save" : "Next"}
              </button>

              {step === "phoneCode" && resend(sendPhoneCode)}
              {step === "code" && resend(sendCode)}
              {step === "upi" && (
                <button type="button" onClick={() => token && void finish(token)} className={AUTH_LINK}>
                  Skip for now
                </button>
              )}
            </form>

            {step === "phone" && (
              <div className="mt-5 flex flex-col gap-3">
                <div className="flex items-center gap-3 text-[13px] text-[var(--sw-muted)]" aria-hidden="true">
                  <span className="h-px flex-1 bg-[var(--sw-line)]" />
                  or
                  <span className="h-px flex-1 bg-[var(--sw-line)]" />
                </div>
                {inApp && (
                  <p className="rounded-xl bg-[var(--sw-note-bg)] px-4 py-3 text-center text-[15px] text-[var(--sw-note-fg)]">
                    You&apos;re in {inApp}&apos;s built-in browser, where Google sign-in can fail. Use your mobile number, or
                    tap the ⋯ menu and choose <b>Open in Safari</b> or <b>Open in Chrome</b>.
                  </p>
                )}
                {useSheet ? (
                  <GoogleSheetButton
                    clientId={google!.clientId!}
                    onCredential={(c) => void signInWithIdToken(c)}
                    onUnavailable={() => setGisFailed(true)}
                  />
                ) : (
                  <button type="button" onClick={() => void startGoogle()} disabled={googleBusy} className={AUTH_SECONDARY}>
                    {GOOGLE} Continue with Google
                  </button>
                )}
                {googleError && <AuthError>{googleError}</AuthError>}
                {googleFailed && (
                  <button type="button" onClick={googleInBrowser} className={AUTH_LINK}>
                    Try Google in the browser
                  </button>
                )}
                <button type="button" onClick={() => go("email")} className={AUTH_LINK}>
                  Use email instead
                </button>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </AuthCard>
    </div>
  );
}
