"use client";

import * as React from "react";
import { SW_GLOBAL_CSS } from "./sw-ui";

/**
 * SplitEco's calm full-screen message — the "Something went wrong" and
 * "Page not found" pages. Plain CSS (no Tailwind) so it also works inside
 * global-error, which replaces the root layout and its stylesheet.
 * Never shows stack traces: only a short reference code when there is one.
 */
const CSS = `
.sw-status { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
  padding: max(24px, env(safe-area-inset-top)) 24px max(24px, env(safe-area-inset-bottom));
  background: var(--sw-bg); color: var(--sw-fg); text-align: center; }
.sw-status-card { width: 100%; max-width: 340px; }
.sw-status-mark { width: 64px; height: 64px; margin: 0 auto 20px; border-radius: 9999px;
  display: grid; place-items: center; background: var(--sw-bg-2); color: var(--sw-accent); font-size: 30px; line-height: 1; }
.sw-status h1 { margin: 0 0 8px; font-size: 22px; line-height: 28px; }
.sw-status p { margin: 0; font-size: 16px; line-height: 22px; color: var(--sw-muted); }
.sw-status-actions { margin-top: 24px; display: flex; flex-direction: column; gap: 10px; }
.sw-status-btn { display: flex; align-items: center; justify-content: center; height: 46px; border-radius: 6px;
  font-size: 17px; font-weight: 600; text-decoration: none; cursor: pointer; border: 1px solid transparent; font-family: inherit; }
.sw-status-primary { background: var(--sw-main); border-color: var(--sw-main); color: var(--sw-on-main); }
.sw-status-secondary { background: transparent; border-color: var(--sw-line-strong, var(--sw-line)); color: var(--sw-fg); }
.sw-status-ref { margin-top: 20px !important; font-size: 12px !important; font-family: ui-monospace, Menlo, monospace; opacity: .7; }
`;

function storedTheme(): "light" | "dark" | undefined {
  try {
    const t = window.localStorage.getItem("opensplit.theme");
    return t === "light" || t === "dark" ? t : undefined;
  } catch {
    return undefined;
  }
}

export function SwStatusScreen({
  mark,
  title,
  message,
  onRetry,
  reference,
}: {
  mark: string;
  title: string;
  message: string;
  onRetry?: (() => void) | undefined;
  reference?: string | undefined;
}) {
  const [theme, setTheme] = React.useState<"light" | "dark" | undefined>(undefined);
  React.useEffect(() => setTheme(storedTheme()), []);
  return (
    <div className="sw-root sw-status" data-theme={theme} role="main">
      <style>{SW_GLOBAL_CSS + CSS}</style>
      <div className="sw-status-card">
        <div className="sw-status-mark" aria-hidden>
          {mark}
        </div>
        <h1>{title}</h1>
        <p>{message}</p>
        <div className="sw-status-actions">
          {onRetry && (
            <button type="button" className="sw-status-btn sw-status-primary" onClick={onRetry}>
              Try again
            </button>
          )}
          {/* A full load, not client routing: the app state may be what broke. */}
          <a href="/" className={`sw-status-btn ${onRetry ? "sw-status-secondary" : "sw-status-primary"}`}>
            Go home
          </a>
        </div>
        {reference && <p className="sw-status-ref">Ref {reference}</p>}
      </div>
    </div>
  );
}
