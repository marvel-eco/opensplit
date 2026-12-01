"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, LayoutGrid } from "lucide-react";
import type { OidcConsentDecision, OidcConsentRequestView } from "@saas/contracts";
import { useSession } from "@/lib/session";
import { wrap } from "@/lib/api";
import { loginUrlReturningTo } from "@/lib/return-path";
import {
  consentFailureIsExpired,
  consentFailureText,
  consentRequestFrom,
  decideConsent,
  getConsentRequest,
  rememberPartnerApp,
  scopeLines,
} from "@/lib/oidc-consent";
import { SW_GLOBAL_CSS } from "@/components/splits/sw-ui";

/**
 * "Sign in with SplitEco" (HB-3): identity-worker's /oauth/authorize sends
 * the browser here with `?request=`. Signed out goes to /login and comes back
 * with the request kept (email, Google and the app's native sign-in all
 * return through the remembered path). Allow and Deny both go back to the app.
 */

const PRIMARY =
  "flex h-12 w-full items-center justify-center rounded-full bg-[var(--sw-teal)] text-[17px] font-bold text-white transition-opacity disabled:opacity-40";
const SECONDARY =
  "flex h-12 w-full items-center justify-center rounded-full border border-[var(--sw-line-strong)] text-[17px] font-bold disabled:opacity-40";

type View =
  | { kind: "loading" }
  | { kind: "ready"; request: string; info: OidcConsentRequestView }
  | { kind: "expired"; text: string | null }
  | { kind: "failed"; message: string }
  | { kind: "leaving"; text: string };

function Spinner() {
  return <span className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />;
}

function AppIcon({ name, iconUrl }: { name: string; iconUrl: string | null }) {
  const [broken, setBroken] = React.useState(false);
  if (iconUrl && !broken) {
    return <img src={iconUrl} alt="" onError={() => setBroken(true)} className="h-16 w-16 rounded-[20px] bg-[var(--sw-bg-2)] object-cover" />;
  }
  return (
    <span className="flex h-16 w-16 items-center justify-center rounded-[20px] bg-[var(--sw-teal)] text-[28px] font-bold text-white">
      {name.trim().charAt(0).toUpperCase() || <LayoutGrid className="h-8 w-8" />}
    </span>
  );
}

export default function OauthConsentPage() {
  const router = useRouter();
  const { client, token } = useSession();
  const [view, setView] = React.useState<View>({ kind: "loading" });
  const [busy, setBusy] = React.useState<OidcConsentDecision | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [you, setYou] = React.useState("");

  React.useEffect(() => {
    if (!token) {
      router.replace(loginUrlReturningTo(`${window.location.pathname}${window.location.search}`));
      return;
    }
    const request = consentRequestFrom(new URLSearchParams(window.location.search).get("request"));
    if (!request) {
      setView({ kind: "expired", text: null });
      return;
    }
    let cancelled = false;
    void getConsentRequest(client, request).then((r) => {
      if (cancelled) return;
      if (r.ok) setView({ kind: "ready", request, info: r.data });
      else if (consentFailureIsExpired(r)) setView({ kind: "expired", text: consentFailureText(r) });
      else setView({ kind: "failed", message: r.error.message });
    });
    void wrap(() => client.auth.getProfile()).then((p) => {
      if (!cancelled && p.ok) setYou(p.data.user.displayName || p.data.user.email || "");
    });
    return () => {
      cancelled = true;
    };
  }, [client, router, token]);

  const decide = async (request: string, info: OidcConsentRequestView, decision: OidcConsentDecision) => {
    setBusy(decision);
    setError(null);
    const r = await decideConsent(client, request, decision);
    if (!r.ok) {
      setBusy(null);
      if (consentFailureIsExpired(r)) setView({ kind: "expired", text: consentFailureText(r) });
      else setError(r.error.message);
      return;
    }
    if (decision === "approve") rememberPartnerApp(info.client);
    setView({ kind: "leaving", text: decision === "approve" ? `Going back to ${info.client.name}…` : "Denied. Going back…" });
    window.location.assign(r.data.redirectTo);
  };

  return (
    <div
      className="sw-root fixed inset-0 flex flex-col overflow-y-auto bg-[var(--sw-bg)] text-[var(--sw-fg)]"
      style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif' }}
    >
      <style>{SW_GLOBAL_CSS}</style>
      <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col px-6 pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(16px,env(safe-area-inset-top))]">
        {view.kind === "loading" && (
          <div className="flex flex-1 items-center justify-center" aria-busy="true">
            <span className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--sw-teal)] border-t-transparent" />
          </div>
        )}

        {(view.kind === "expired" || view.kind === "failed" || view.kind === "leaving") && (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-[20px] bg-[var(--sw-bg-2)] text-[var(--sw-muted)]">
              <LayoutGrid className="h-8 w-8" />
            </span>
            <h1 className="mt-6 text-[20px] font-bold">
              {view.kind === "expired" ? "This sign-in request has expired" : view.kind === "failed" ? "Couldn't load this request" : view.text}
            </h1>
            {view.kind === "expired" && (
              <p className="mt-2 max-w-[300px] text-[15px] text-[var(--sw-muted)]">
                {view.text ?? "Sign-in requests last ten minutes. Go back to the app and try again."}
              </p>
            )}
            {view.kind === "failed" && <p className="mt-2 max-w-[300px] text-[15px] text-[var(--sw-muted)]">{view.message}</p>}
          </div>
        )}

        {view.kind === "ready" && (
          <div className="flex flex-1 flex-col">
            <div className="flex flex-col items-center pt-8 text-center">
              <AppIcon name={view.info.client.name} iconUrl={view.info.client.iconUrl} />
              <h1 className="mt-5 text-[28px] font-bold leading-tight">Sign in to {view.info.client.name} with SplitEco?</h1>
              {you && <p className="mt-2 text-[15px] text-[var(--sw-muted)]">Signed in as {you}</p>}
            </div>

            <p className="px-1 pb-2 pt-6 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">
              {view.info.client.name} will be able to
            </p>
            <ul className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
              {scopeLines(view.info.scopes).map((line) => (
                <li key={line.scope} className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 last:border-0">
                  <Check className="h-5 w-5 shrink-0 text-[var(--sw-pos)]" />
                  <span className="flex-1">
                    <span className="block text-[17px]">{line.label}</span>
                    <span className="block text-[13px] text-[var(--sw-muted)]">{line.sub}</span>
                  </span>
                </li>
              ))}
            </ul>

            <div className="mt-4 rounded-2xl bg-[var(--sw-bg-2)] px-4 py-3">
              <p className="text-[13px] text-[var(--sw-muted)]">You'll go back to</p>
              <p className="break-all text-[17px]">{view.info.redirectOrigin}</p>
            </div>
            <p className="px-1 pt-3 text-[13px] text-[var(--sw-muted)]">
              You can disconnect it any time in Account → Connected apps.
            </p>

            {error && <p className="mt-3 text-[15px] text-[var(--sw-err-fg)]">{error}</p>}

            <div className="mt-auto space-y-2 pt-8">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void decide(view.request, view.info, "approve")}
                className={PRIMARY}
              >
                {busy === "approve" ? <Spinner /> : "Allow"}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void decide(view.request, view.info, "deny")}
                className={SECONDARY}
              >
                Deny
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
