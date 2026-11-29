"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft } from "lucide-react";
import { useSession } from "@/lib/session";
import { resolvePostAuthDestination } from "@/lib/last-org";
import { wrap, createClient } from "@/lib/api";
import { UPI_ID_RE } from "@/lib/upi";
import { rememberReturnPath, takeReturnPath } from "@/lib/return-path";
import { SW_GLOBAL_CSS } from "@/components/splits/sw-ui";
import { ROUND_BTN } from "@/components/splits/kit";
import type { OAuthProviderInfo } from "@saas/contracts/auth";

/**
 * OpenSplit sign in / create account. Email codes double as sign-up (no
 * passwords); Google goes through the server's OAuth start. A new account gets
 * two light steps after the code: your name, then an optional UPI ID.
 */

type Step = "start" | "email" | "code" | "name" | "upi";
type Mode = "signin" | "signup";

const EASE = [0.2, 0.8, 0.2, 1] as const;
const INPUT =
  "h-12 w-full rounded-xl border border-[var(--sw-line-strong)] bg-transparent px-4 text-[17px] outline-none placeholder:text-[var(--sw-muted)] focus:border-[var(--sw-teal)]";
const PRIMARY =
  "flex h-12 w-full items-center justify-center rounded-full bg-[var(--sw-teal)] text-[17px] font-bold text-white transition-opacity disabled:opacity-40";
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

export default function LoginPage() {
  const router = useRouter();
  const { client, target, availableTargets, setTarget, setToken, isLocked } = useSession();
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
  const [showToken, setShowToken] = React.useState(false);
  const [tokenInput, setTokenInput] = React.useState("");

  // `/login?next=/connect?req=…`: come back there after signing in.
  React.useEffect(() => {
    rememberReturnPath(new URLSearchParams(window.location.search).get("next"));
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    wrap(() => client.auth.listOAuthProviders()).then((r) => {
      if (!cancelled && r.ok) setProviders(r.data.providers);
    });
    return () => {
      cancelled = true;
    };
  }, [client]);

  const go = (s: Step) => {
    setError(null);
    setStep(s);
  };

  const google = providers.find((p) => p.id === "google");
  const startGoogle = () => {
    if (!google) {
      setError("Google sign-in isn't switched on for this server yet. Use your email for now.");
      return;
    }
    window.location.href = client.auth.oauthStartUrl("google", `${window.location.origin}/auth/callback`);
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
    if (!r.ok) return setError(r.error.message);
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
      return setError(r.error.message);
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
    email: mode === "signup" ? "Create your account" : "Welcome back",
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
              onClick={() => go(step === "code" ? "email" : "start")}
              className={ROUND_BTN}
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
          )}
          {(step === "name" || step === "upi") && (
            <div className="flex gap-1.5" aria-label={`Step ${step === "name" ? 1 : 2} of 2`}>
              <span className="h-1.5 w-8 rounded-full bg-[var(--sw-teal)]" />
              <span className={`h-1.5 w-8 rounded-full ${step === "upi" ? "bg-[var(--sw-teal)]" : "bg-[var(--sw-bg-3)]"}`} />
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
                  <motion.div
                    initial={{ scale: 0.8, rotate: -8 }}
                    animate={{ scale: 1, rotate: 0 }}
                    transition={{ type: "spring", stiffness: 260, damping: 18 }}
                    className="relative h-20 w-20"
                    aria-hidden
                  >
                    <span className="absolute inset-0 rounded-[24px] bg-[var(--sw-teal)]" />
                    <span className="absolute inset-[18px] rounded-full border-[5px] border-white" />
                    <span className="absolute left-1/2 top-[14px] h-[52px] w-[5px] -translate-x-1/2 rotate-45 rounded-full bg-white" />
                  </motion.div>
                  <h1 className="mt-6 text-[28px] font-bold">OpenSplit</h1>
                  <p className="mt-2 max-w-[280px] text-[17px] text-[var(--sw-muted)]">
                    Split bills with friends. Settle up with UPI in one tap.
                  </p>
                </div>
                <div className="space-y-3">
                  <button type="button" onClick={startGoogle} className={SECONDARY}>
                    {GOOGLE} Continue with Google
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signup");
                      go("email");
                    }}
                    className={PRIMARY}
                  >
                    Create account
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signin");
                      go("email");
                    }}
                    className="h-11 w-full text-[17px] font-bold text-[var(--sw-pos)]"
                  >
                    I already have an account
                  </button>
                  {error && <p className="text-center text-[15px] text-[var(--sw-err-fg)]">{error}</p>}
                  <p className="pt-2 text-center text-[13px] text-[var(--sw-muted)]">
                    By continuing you agree to the Acceptable Use Policy.
                  </p>
                </div>
              </>
            ) : (
              <form
                className="flex flex-1 flex-col"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (busy) return;
                  if (step === "email") void sendCode();
                  else if (step === "code") void verify();
                  else if (step === "name") void saveName();
                  else void saveUpi();
                }}
              >
                <h1 className="pt-6 text-[28px] font-bold leading-tight">{title[step]}</h1>

                {step === "email" && (
                  <div className="mt-6 space-y-3">
                    {mode === "signup" && (
                      <input
                        autoFocus
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Your name"
                        autoComplete="name"
                        className={INPUT}
                      />
                    )}
                    <input
                      autoFocus={mode === "signin"}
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
                    <button type="button" onClick={() => void sendCode()} className="mt-4 text-[15px] font-bold text-[var(--sw-pos)]">
                      Send a new code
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

                <div className="mt-auto space-y-2 pt-8">
                  <button
                    type="submit"
                    disabled={
                      busy ||
                      (step === "email" && (!/^\S+@\S+\.\S+$/.test(email.trim()) || (mode === "signup" && !name.trim()))) ||
                      (step === "code" && code.length < 4) ||
                      (step === "name" && !name.trim()) ||
                      (step === "upi" && !upi.trim())
                    }
                    className={PRIMARY}
                  >
                    {busy ? <Spinner /> : step === "email" ? "Send code" : step === "code" ? "Continue" : step === "name" ? "Next" : "Save UPI ID"}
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
                  {step === "email" && (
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

        {step === "start" && (
          <div className="pt-4 text-center">
            {!showToken ? (
              <button type="button" onClick={() => setShowToken(true)} className="text-[13px] text-[var(--sw-muted)] underline-offset-2 hover:underline">
                Developer sign-in
              </button>
            ) : (
              <div className="space-y-2 text-left">
                <input
                  type="password"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Paste a bearer token"
                  className={INPUT}
                />
                <button
                  type="button"
                  disabled={!tokenInput}
                  onClick={() => {
                    setToken(tokenInput);
                    void finish(tokenInput);
                  }}
                  className={PRIMARY}
                >
                  Continue with token
                </button>
                {!isLocked && availableTargets.length > 1 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {availableTargets.map((t) => (
                      <button
                        key={t.name}
                        type="button"
                        onClick={() => setTarget(t)}
                        className={`rounded-full border px-3 py-1 text-[13px] ${t.name === target.name ? "border-[var(--sw-teal)] font-bold text-[var(--sw-pos)]" : "border-[var(--sw-line-strong)]"}`}
                      >
                        {t.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
