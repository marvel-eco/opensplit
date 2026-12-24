"use client";

import { detectInAppBrowser } from "@/lib/in-app-browser";
import * as React from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft } from "lucide-react";
import { useSession } from "@/lib/session";
import { resolvePostAuthDestination } from "@/lib/last-org";
import { wrap, createClient } from "@/lib/api";
import { UPI_ID_RE } from "@/lib/upi";
import { rememberReturnPath, takeReturnPath } from "@/lib/return-path";
import { isNative, nativeGoogleCard, nativeSignIn } from "@/lib/native";
import { SW_GLOBAL_CSS } from "@/components/splits/sw-ui";
import { ROUND_BTN } from "@/components/splits/kit";
import { BrandMark } from "@/components/splits/brand-mark";
import { GoogleSheetButton } from "@/components/splits/google-sheet-button";
import type { OAuthProviderInfo, PhoneMethodsResponse } from "@saas/contracts/auth";
import { maskPhone, normalizePhone } from "@saas/contracts/splits";
import { sendSmsCode, SmsError, type SmsCode } from "@/lib/firebase-sms";

/**
 * SplitEco sign in / create account (epic phone-sign-in, PS-4). Every account
 * has a verified phone: you sign up with a code to your phone, or with Google
 * and then a phone (PS-5). You sign in with a phone code, Google, or an email
 * code for an account that has an email. A new account gets two light steps
 * after: your name, then an optional UPI ID.
 */

type Step = "start" | "phone" | "phoneCode" | "email" | "code" | "name" | "upi";
type Mode = "signin" | "signup";

const EASE = [0.2, 0.8, 0.2, 1] as const;
const INPUT =
  "h-12 w-full rounded-xl border border-[var(--sw-line-strong)] bg-transparent px-4 text-[17px] outline-none placeholder:text-[var(--sw-muted)] focus:border-[var(--sw-accent)]";
const PRIMARY =
  "flex h-12 w-full items-center justify-center rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] transition-opacity disabled:opacity-40";
const SECONDARY =
  "flex h-12 w-full items-center justify-center gap-3 rounded-full border border-[var(--sw-line-strong)] text-[17px] font-bold";

const GOOGLE = (
  <svg viewBox="0 0 18 18" aria-hidden="true" className="h-5 w-5">
    <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" />
    <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.02-3.7H.96v2.34A9 9 0 0 0 9 18z" />
    <path fill="#FBBC05" d="M3.98 10.72a5.4 5.4 0 0 1 0-3.44V4.94H.96a9 9 0 0 0 0 8.12l3.02-2.34z" />
    <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 9 0 9 9 0 0 0 .96 4.94l3.02 2.34C4.68 5.16 6.66 3.58 9 3.58z" />
  </svg>
);

function Spinner() {
  return <span className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />;
}

/** Sign-in errors in plain words; the server's own message when it is already one. */
function friendlyLoginError(code: string, message: string): string {
  if (code === "network_error") return "Couldn't reach SplitEco. Check your connection and try again.";
  if (code === "internal_error") return "Something went wrong on our side. Please try again in a moment.";
  return message;
}

export default function LoginPage() {
  const router = useRouter();
  const { client, target, setToken } = useSession();
  const [step, setStep] = React.useState<Step>("start");
  const [mode, setMode] = React.useState<Mode>("signin");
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
  const [phone, setPhone] = React.useState("");
  const [phoneHint, setPhoneHint] = React.useState("");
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
    setNoAccount(false);
    setStep(s);
  };

  const sendPhoneCode = async () => {
    const e164 = normalizePhone(phone);
    if (!e164) return setError("Enter a mobile number, like 98765 43210 or +44 7700 900123.");
    if (!phoneMethods?.sms) return setError("Phone codes aren't available right now. Please try again later.");
    setBusy(true);
    setError(null);
    try {
      smsRef.current?.cancel();
      smsRef.current = await sendSmsCode(phoneMethods.sms, e164);
      setPhoneHint(maskPhone(e164));
      setNowMs(Date.now());
      setResendAt(Date.now() + 30_000);
      setCode("");
      go("phoneCode");
    } catch (err) {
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
      setMode("signup");
      go("name");
      return;
    }
    setPhoneProof(null);
    setToken(r.data.token);
    setLocalToken(r.data.token);
    if (r.data.status === "created") go("upi");
    else await finish(r.data.token);
  };

  const verifyPhoneCode = async () => {
    if (!smsRef.current) return go("phone");
    setBusy(true);
    setError(null);
    try {
      const idToken = await smsRef.current.confirm(code.trim());
      smsRef.current = null;
      await phoneSignIn(idToken);
    } catch (err) {
      setError(err instanceof SmsError ? err.message : "Couldn't check the code. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const google = providers.find((p) => p.id === "google");
  // A second tap used to start a second flow; now it's ignored until the page
  // unloads (or comes back from the bfcache).
  const [googleBusy, setGoogleBusy] = React.useState(false);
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
    setError(null);
    setGoogleBusy(true);
    const r = await wrap(() => client.auth.googleIdTokenSignIn(credential));
    setGoogleBusy(false);
    if (!r.ok) return setError(r.error.message || "Google sign-in didn't finish. Please try again.");
    setToken(r.data.token);
    void finish(r.data.token);
  };

  const startGoogle = async () => {
    if (googleBusy) return;
    if (!google) {
      setError("Google sign-in isn't switched on for this server yet. Use your email for now.");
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
      setError(null);
      setGoogleBusy(true);
      const card = await nativeGoogleCard(google.clientId);
      setGoogleBusy(false);
      if (card === "cancelled") return;
      if (card !== "unavailable") return void signInWithIdToken(card.credential);
    }
    // MB-3: Google refuses sign-in inside the app's web view, so the app runs
    // it in the system sheet and trades the returned code for the session.
    void nativeSignIn(startUrl).then((r) => {
      if ("token" in r) {
        setToken(r.token);
        void finish(r.token);
      } else if (r.error !== "access_denied") {
        setError("Google sign-in didn't finish. Please try again.");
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

  const verify = async () => {
    if (!challengeId) return;
    setBusy(true);
    setError(null);
    const r = await wrap(() => client.auth.loginComplete({ challengeId, code: code.trim() }));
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
    if (mode === "signup" || !current || current.includes("@")) {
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

  const title: Record<Step, string> = {
    start: "",
    phone: mode === "signup" ? "Create your account" : "Welcome back",
    phoneCode: "Enter the code",
    email: "Sign in with email",
    code: "Check your email",
    name: "What should friends call you?",
    upi: "Get paid back faster",
  };

  return (
    <div
      className="sw-root fixed inset-0 flex flex-col overflow-y-auto bg-[var(--sw-bg)] text-[var(--sw-fg)]"
      style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif' }}
    >
      <style>{SW_GLOBAL_CSS}</style>

      <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col px-6 pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(16px,env(safe-area-inset-top))]">
        <div className="flex h-11 items-center">
          {step !== "start" && step !== "name" && step !== "upi" && (
            <button
              type="button"
              aria-label="Back"
              onClick={() => go(step === "code" ? "email" : step === "phoneCode" || step === "email" ? "phone" : "start")}
              className={ROUND_BTN}
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
          )}
          {(step === "name" || step === "upi") && (
            <div className="flex gap-1.5" aria-label={`Step ${step === "name" ? 1 : 2} of 2`}>
              <span className="h-1.5 w-8 rounded-full bg-[var(--sw-mark)]" />
              <span className={`h-1.5 w-8 rounded-full ${step === "upi" ? "bg-[var(--sw-mark)]" : "bg-[var(--sw-bg-3)]"}`} />
            </div>
          )}
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.25, ease: EASE }}
            className="flex flex-1 flex-col"
          >
            {step === "start" ? (
              <>
                <div className="flex flex-1 flex-col items-center justify-center text-center">
                  <BrandMark size={84} animate />
                  <h1 className="mt-6 text-[28px] font-bold">SplitEco</h1>
                  <p className="mt-2 max-w-[280px] text-[17px] text-[var(--sw-muted)]">
                    Split bills with friends. Settle up with UPI in one tap.
                  </p>
                </div>
                <div className="space-y-3">
                  {inApp && (
                    <p className="rounded-xl bg-[var(--sw-note-bg)] px-4 py-3 text-center text-[15px] text-[var(--sw-note-fg)]">
                      You&apos;re in {inApp}&apos;s built-in browser, where Google sign-in can fail. Tap
                      the ⋯ menu and choose <b>Open in Safari</b> or <b>Open in Chrome</b>, or sign in with
                      your email below.
                    </p>
                  )}
                  {useSheet ? (
                    <GoogleSheetButton
                      clientId={google!.clientId!}
                      onCredential={(c) => void signInWithIdToken(c)}
                      onUnavailable={() => setGisFailed(true)}
                    />
                  ) : (
                    <button type="button" onClick={() => void startGoogle()} disabled={googleBusy} className={SECONDARY}>
                      {GOOGLE} Continue with Google
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signup");
                      go("phone");
                    }}
                    className={PRIMARY}
                  >
                    Create account
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signin");
                      go("phone");
                    }}
                    className="h-11 w-full text-[17px] font-bold text-[var(--sw-pos)]"
                  >
                    I already have an account
                  </button>
                  {error && <p className="text-center text-[15px] text-[var(--sw-err-fg)]">{error}</p>}
                  <p className="pt-2 text-center text-[13px] text-[var(--sw-muted)]">
                    By continuing you agree to the{" "}
                    <a href="/terms" className="underline">Terms</a> and{" "}
                    <a href="/privacy" className="underline">Privacy policy</a>.
                  </p>
                </div>
              </>
            ) : (
              <form
                className="flex flex-1 flex-col"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (busy) return;
                  if (step === "phone") void sendPhoneCode();
                  else if (step === "phoneCode") void verifyPhoneCode();
                  else if (step === "email") void sendCode();
                  else if (step === "code") void verify();
                  else if (step === "name") void saveName();
                  else void saveUpi();
                }}
              >
                <h1 className="pt-6 text-[28px] font-bold leading-tight">{title[step]}</h1>

                {step === "phone" && (
                  <div className="mt-6 space-y-3">
                    <input
                      autoFocus
                      type="tel"
                      inputMode="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Mobile number, like 98765 43210"
                      autoComplete="tel"
                      className={INPUT}
                    />
                    <p className="text-[13px] text-[var(--sw-muted)]">
                      {mode === "signup"
                        ? "We'll text you a code to check it's yours. Friends find you by this number."
                        : "We'll text you a code. No password to remember."}
                    </p>
                    {phoneMethods && !phoneMethods.sms && (
                      <p className="rounded-xl bg-[var(--sw-note-bg)] px-4 py-3 text-[15px] text-[var(--sw-note-fg)]">
                        Phone codes aren&apos;t available right now.{" "}
                        {mode === "signup" ? "Try Continue with Google instead." : "Sign in with Google or your email instead."}
                      </p>
                    )}
                  </div>
                )}

                {step === "phoneCode" && (
                  <div className="mt-2">
                    <p className="text-[15px] text-[var(--sw-muted)]">
                      We texted a code to <span className="font-bold text-[var(--sw-fg)]">{phoneHint}</span>
                    </p>
                    <input
                      autoFocus
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\s/g, ""))}
                      placeholder="123456"
                      maxLength={6}
                      className={`${INPUT} mt-6 h-14 text-center text-[28px] font-bold tracking-[0.4em]`}
                    />
                    <button
                      type="button"
                      onClick={() => void sendPhoneCode()}
                      disabled={busy || resendWait > 0}
                      className="mt-4 text-[15px] font-bold text-[var(--sw-pos)] disabled:text-[var(--sw-muted)]"
                    >
                      {resendWait > 0 ? `Send a new code in ${resendWait}s` : "Send a new code"}
                    </button>
                  </div>
                )}

                {step === "email" && (
                  <div className="mt-6 space-y-3">
                    <input
                      autoFocus
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email"
                      autoComplete="email"
                      className={INPUT}
                    />
                    <p className="text-[13px] text-[var(--sw-muted)]">We&apos;ll email you a code. No password to remember.</p>
                  </div>
                )}

                {step === "code" && (
                  <div className="mt-2">
                    <p className="text-[15px] text-[var(--sw-muted)]">
                      We sent a code to <span className="font-bold text-[var(--sw-fg)]">{emailHint}</span>
                    </p>
                    <input
                      autoFocus
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\s/g, ""))}
                      placeholder="123456"
                      maxLength={8}
                      className={`${INPUT} mt-6 h-14 text-center text-[28px] font-bold tracking-[0.4em]`}
                    />
                    {debugCode && <p className="mt-2 text-center text-[13px] text-[var(--sw-muted)]">Test code: {debugCode}</p>}
                    <p className="mt-2 text-[13px] text-[var(--sw-muted)]">The code works for 10 minutes. Only the newest code works.</p>
                    <button
                      type="button"
                      onClick={() => void sendCode()}
                      disabled={busy || resendWait > 0}
                      className="mt-4 text-[15px] font-bold text-[var(--sw-pos)] disabled:text-[var(--sw-muted)]"
                    >
                      {resendWait > 0 ? `Send a new code in ${resendWait}s` : "Send a new code"}
                    </button>
                  </div>
                )}

                {step === "name" && (
                  <div className="mt-6 space-y-3">
                    <input
                      autoFocus
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name"
                      autoComplete="name"
                      className={INPUT}
                    />
                    <p className="text-[13px] text-[var(--sw-muted)]">This is how you show up in groups and expenses.</p>
                  </div>
                )}

                {step === "upi" && (
                  <div className="mt-2">
                    <p className="text-[15px] text-[var(--sw-muted)]">
                      Add your UPI ID and friends who owe you can pay in one tap. Only people in your groups see it.
                    </p>
                    <input
                      autoFocus
                      value={upi}
                      onChange={(e) => setUpi(e.target.value)}
                      placeholder="yourname@okhdfcbank"
                      autoCapitalize="none"
                      autoCorrect="off"
                      className={`${INPUT} mt-6`}
                    />
                  </div>
                )}

                {error && <p className="mt-3 text-[15px] text-[var(--sw-err-fg)]">{error}</p>}
                {noAccount && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signup");
                      go("phone");
                    }}
                    className="mt-2 text-left text-[15px] font-bold text-[var(--sw-pos)]"
                  >
                    Create an account with your phone
                  </button>
                )}

                <div className="mt-auto space-y-2 pt-8">
                  <button
                    type="submit"
                    disabled={
                      busy ||
                      (step === "phone" && (!phone.trim() || !phoneMethods?.sms)) ||
                      (step === "phoneCode" && code.length < 6) ||
                      (step === "email" && (!/^\S+@\S+\.\S+$/.test(email.trim()) || resendWait > 0)) ||
                      (step === "code" && code.length < 4) ||
                      (step === "name" && !name.trim()) ||
                      (step === "upi" && !upi.trim())
                    }
                    className={PRIMARY}
                  >
                    {busy ? <Spinner /> : step === "phone" ? "Send code" : step === "email" ? (resendWait > 0 ? `Send code in ${resendWait}s` : "Send code") : step === "code" || step === "phoneCode" ? "Continue" : step === "name" ? "Next" : "Save UPI ID"}
                  </button>
                  {step === "upi" && (
                    <button
                      type="button"
                      onClick={() => token && void finish(token)}
                      className="h-11 w-full text-[17px] font-bold text-[var(--sw-muted)]"
                    >
                      Skip for now
                    </button>
                  )}
                  {step === "phone" && mode === "signin" && (
                    <button type="button" onClick={() => go("email")} className="h-11 w-full text-[15px] font-bold text-[var(--sw-pos)]">
                      Sign in with email instead
                    </button>
                  )}
                  {step === "phone" && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode(mode === "signup" ? "signin" : "signup");
                        setError(null);
                      }}
                      className="h-11 w-full text-[15px] text-[var(--sw-muted)]"
                    >
                      {mode === "signup" ? "Already have an account? " : "New here? "}
                      <span className="font-bold text-[var(--sw-pos)]">{mode === "signup" ? "Sign in" : "Create account"}</span>
                    </button>
                  )}
                </div>
              </form>
            )}
          </motion.div>
        </AnimatePresence>

      </div>
    </div>
  );
}
