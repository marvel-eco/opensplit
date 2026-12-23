"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Sparkles } from "lucide-react";
import { useSession } from "@/lib/session";
import { wrap } from "@/lib/api";
import { mcpWorkerOrigin } from "@/lib/app-config";
import { loginUrlReturningTo } from "@/lib/return-path";
import {
  SCOPE_ROWS,
  allowFlow,
  clientNameOf,
  connectReqFrom,
  defaultSwitches,
  denyFlow,
  flipScope,
  isExpired,
  mcpConnectApi,
  type ConnectRequestInfo,
  type ScopeSwitches,
} from "@/lib/mcp-connect";
import { SW_GLOBAL_CSS } from "@/components/splits/sw-ui";
import { SwitchKnob } from "@/components/splits/kit";

/**
 * Connect an AI assistant: mcp-worker's /authorize sends the browser here
 * with `?req=`. Signed out goes to /login and comes back. Allow mints a
 * delegation and hands it to mcp-worker, which says where to go next.
 */

const PRIMARY =
  "flex h-12 w-full items-center justify-center rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] transition-opacity disabled:opacity-40";
const SECONDARY =
  "flex h-12 w-full items-center justify-center rounded-full border border-[var(--sw-line-strong)] text-[17px] font-bold disabled:opacity-40";

type View =
  | { kind: "loading" }
  | { kind: "ready"; info: ConnectRequestInfo }
  | { kind: "expired" }
  | { kind: "failed"; message: string }
  | { kind: "leaving"; text: string };

function Spinner() {
  return <span className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />;
}

export default function ConnectPage() {
  const router = useRouter();
  const { client, token, target } = useSession();
  const [view, setView] = React.useState<View>({ kind: "loading" });
  const [switches, setSwitches] = React.useState<ScopeSwitches>(defaultSwitches);
  const [busy, setBusy] = React.useState<"allow" | "deny" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [you, setYou] = React.useState<string>("");

  const api = React.useMemo(
    () => mcpConnectApi(mcpWorkerOrigin(target.name), token, (url, init) => fetch(url, init)),
    [target.name, token],
  );

  React.useEffect(() => {
    if (!token) {
      router.replace(loginUrlReturningTo(`${window.location.pathname}${window.location.search}`));
      return;
    }
    const req = connectReqFrom(new URLSearchParams(window.location.search).get("req"));
    if (!req) {
      setView({ kind: "expired" });
      return;
    }
    let cancelled = false;
    void api.request(req).then((r) => {
      if (cancelled) return;
      if (r.ok) setView({ kind: "ready", info: r.data });
      else if (isExpired(r)) setView({ kind: "expired" });
      else setView({ kind: "failed", message: r.message });
    });
    void wrap(() => client.auth.getProfile()).then((p) => {
      if (!cancelled && p.ok) setYou(p.data.user.displayName || p.data.user.email || "");
    });
    return () => {
      cancelled = true;
    };
  }, [api, client, router, token]);

  const go = (url: string) => window.location.assign(url);

  const allow = async (info: ConnectRequestInfo) => {
    setBusy("allow");
    setError(null);
    const out = await allowFlow(
      {
        createDelegation: (body) => wrap(() => client.auth.createDelegation(body)),
        revokeDelegation: (id) => wrap(() => client.auth.revokeDelegation(id)),
        complete: api.complete,
        go,
      },
      info,
      switches,
    );
    if (out.kind === "allowed") return setView({ kind: "leaving", text: "Allowed. Going back to your assistant…" });
    setBusy(null);
    if (out.kind === "expired") setView({ kind: "expired" });
    else if (out.kind === "failed") setError(out.message);
  };

  const deny = async (info: ConnectRequestInfo) => {
    setBusy("deny");
    setError(null);
    const out = await denyFlow({ deny: api.deny, go }, info.req);
    if (out.kind === "expired") return setView({ kind: "expired" });
    setView({ kind: "leaving", text: out.kind === "denied" && out.redirectTo ? "Denied. Going back…" : "Denied. You can close this page." });
  };

  return (
    <div
      className="sw-root fixed inset-0 flex flex-col overflow-y-auto bg-[var(--sw-bg)] text-[var(--sw-fg)]"
      style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif' }}
    >
      <style>{SW_GLOBAL_CSS}</style>
      <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col px-6 pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(16px,env(safe-area-inset-top))]">
        {view.kind === "loading" && (
          <div className="flex flex-1 items-center justify-center">
            <span className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--sw-accent)] border-t-transparent" />
          </div>
        )}

        {(view.kind === "expired" || view.kind === "failed" || view.kind === "leaving") && (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-[20px] bg-[var(--sw-bg-2)] text-[var(--sw-muted)]">
              <Sparkles className="h-8 w-8" />
            </span>
            <h1 className="mt-6 text-[20px] font-bold">
              {view.kind === "expired" ? "This request has expired" : view.kind === "failed" ? "Couldn't load this request" : view.text}
            </h1>
            {view.kind === "expired" && (
              <p className="mt-2 max-w-[300px] text-[15px] text-[var(--sw-muted)]">
                Connection requests last ten minutes. Start again from your assistant.
              </p>
            )}
            {view.kind === "failed" && <p className="mt-2 max-w-[300px] text-[15px] text-[var(--sw-muted)]">{view.message}</p>}
          </div>
        )}

        {view.kind === "ready" && (
          <div className="flex flex-1 flex-col">
            <div className="flex flex-col items-center pt-8 text-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-[20px] bg-[var(--sw-main)] text-[var(--sw-on-main)]">
                <Sparkles className="h-8 w-8" />
              </span>
              <h1 className="mt-5 text-[28px] font-bold leading-tight">Connect {clientNameOf(view.info)} to SplitEco?</h1>
              {you && <p className="mt-2 text-[15px] text-[var(--sw-muted)]">Signed in as {you}</p>}
            </div>

            <div className="mt-6 overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
              <div className="border-b border-[var(--sw-line)] px-4 py-3">
                <p className="text-[13px] text-[var(--sw-muted)]">App</p>
                <p className="break-words text-[17px]">{clientNameOf(view.info)}</p>
                {view.info.clientDomain && <p className="text-[13px] text-[var(--sw-muted)]">From {view.info.clientDomain}</p>}
              </div>
              <div className="px-4 py-3">
                <p className="text-[13px] text-[var(--sw-muted)]">Access goes to</p>
                <p className="break-all text-[17px]">{view.info.redirectHost}</p>
              </div>
            </div>
            {view.info.redirectIsLoopback && (
              <p className="mt-3 flex gap-2 rounded-xl bg-[var(--sw-bg-2)] px-4 py-3 text-[15px]">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--sw-accent)]" />
                <span>This sends access to an app running on this computer. Only allow it if you just started the connection yourself.</span>
              </p>
            )}

            <p className="px-1 pb-2 pt-6 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">It will be able to</p>
            <div className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
              {SCOPE_ROWS.map((row) => {
                const on = row.required || switches[row.scope];
                return (
                  <button
                    key={row.scope}
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-disabled={row.required}
                    onClick={() => setSwitches((s) => flipScope(s, row.scope))}
                    className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-left last:border-0"
                  >
                    <span className="flex-1">
                      <span className="block text-[17px]">{row.label}</span>
                      <span className="block text-[13px] text-[var(--sw-muted)]">{row.required ? `${row.sub} · required` : row.sub}</span>
                    </span>
                    <SwitchKnob on={on} disabled={row.required} />
                  </button>
                );
              })}
            </div>
            <p className="px-1 pt-3 text-[13px] text-[var(--sw-muted)]">
              It can never settle up or move money. Disconnect any time in Account → AI assistants.
            </p>

            {error && <p className="mt-3 text-[15px] text-[var(--sw-err-fg)]">{error}</p>}

            <div className="mt-auto space-y-2 pt-8">
              <button type="button" disabled={busy !== null} onClick={() => void allow(view.info)} className={PRIMARY}>
                {busy === "allow" ? <Spinner /> : "Allow"}
              </button>
              <button type="button" disabled={busy !== null} onClick={() => void deny(view.info)} className={SECONDARY}>
                Deny
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
