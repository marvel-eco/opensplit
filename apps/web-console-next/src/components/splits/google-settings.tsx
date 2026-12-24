"use client";

/**
 * Account → Google (epic phone-sign-in, PS-7): link Google so "Continue with
 * Google" signs in to this account, or unlink it. Your phone always stays a
 * way in. In the phone apps Google's in-page button can't run, so linking
 * happens on the website.
 */
import * as React from "react";
import type { OpenSplit } from "@saas/sdk";
import { wrap } from "@/lib/api";
import { isNative } from "@/lib/native";
import { GoogleSheetButton } from "./google-sheet-button";

export function GoogleSettings({
  client,
  onChanged,
  onToast,
  confirm,
}: {
  client: OpenSplit;
  /** Linking can add your email too: reload the profile. */
  onChanged: () => void;
  onToast: (msg: string) => void;
  confirm: (title: string, body: string, action: string) => Promise<boolean>;
}) {
  const [linked, setLinked] = React.useState<boolean | null>(null);
  const [clientId, setClientId] = React.useState<string | null>(null);
  const [native, setNative] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [unavailable, setUnavailable] = React.useState(false);

  React.useEffect(() => {
    setNative(isNative());
    let live = true;
    void wrap(() => client.auth.linkedIdentities()).then((r) => {
      if (!live) return;
      if (r.ok) setLinked(r.data.providers.includes("google"));
      else setError("Couldn't check whether Google is linked. Please try again later.");
    });
    void wrap(() => client.auth.listOAuthProviders()).then((r) => {
      if (live && r.ok) setClientId(r.data.providers.find((p) => p.id === "google")?.clientId ?? null);
    });
    return () => {
      live = false;
    };
  }, [client]);

  const link = async (credential: string) => {
    setBusy(true);
    setError(null);
    const r = await wrap(() => client.auth.linkGoogle({ credential }));
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setLinked(true);
    onToast(r.data.emailAdded ? "Google linked, and its email added" : "Google linked");
    onChanged();
  };

  const unlink = async () => {
    if (!(await confirm("Unlink Google?", "You'll sign in with your phone (or email) instead.", "Unlink"))) return;
    setBusy(true);
    setError(null);
    const r = await wrap(() => client.auth.unlinkGoogle());
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setLinked(false);
    onToast("Google unlinked");
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-[var(--sw-bg-2)] p-4">
        <p className="text-[13px] text-[var(--sw-muted)]">Google</p>
        <p className="mt-1 text-[17px] font-bold">{linked === null ? "…" : linked ? "Linked" : "Not linked"}</p>
        <p className="mt-2 text-[13px] text-[var(--sw-muted)]">
          Optional. Once linked, Continue with Google signs in to this account. Your phone always works too.
        </p>
      </div>

      {error && <p className="text-[15px] text-[var(--sw-err-fg)]">{error}</p>}

      {linked === true && (
        <button
          type="button"
          onClick={() => void unlink()}
          disabled={busy}
          className="flex h-12 w-full items-center justify-center rounded-full bg-[var(--sw-bg-2)] text-[17px] font-bold text-[var(--sw-err-fg)] disabled:opacity-40"
        >
          Unlink Google
        </button>
      )}

      {linked === false &&
        (native ? (
          <p className="text-[15px] text-[var(--sw-muted)]">Link Google from SplitEco on the web, in Account → Google.</p>
        ) : !clientId || unavailable ? (
          <p className="text-[15px] text-[var(--sw-muted)]">Google sign-in isn&apos;t available here right now.</p>
        ) : (
          <div className={busy ? "pointer-events-none opacity-60" : ""}>
            <GoogleSheetButton clientId={clientId} onCredential={(c) => void link(c)} onUnavailable={() => setUnavailable(true)} />
          </div>
        ))}
    </div>
  );
}
