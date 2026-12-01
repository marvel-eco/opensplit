// HB-3 (spliteco-hub design §1): the console side of "Sign in with SplitEco".
//
// identity-worker's /oauth/authorize sends the browser to
// `/oauth/consent?request=<opaque, signed, 10 min>`. This page reads the
// request (GET /v1/auth/oauth/consent), shows the partner app and what it
// asks for, and posts the person's choice (POST /v1/auth/oauth/consent),
// then follows `redirectTo` back to the partner. Contract: @saas/contracts
// (oidc.ts). The SDK has no method for these two routes yet, so they go
// through the client's own transport (same auth, envelope and errors).

import type {
  OidcConsentDecision,
  OidcConsentDecisionResponse,
  OidcConsentRequestView,
} from "@saas/contracts";
import type { Delegation } from "@saas/contracts/delegations";
import type { ApiClient, ApiResult } from "./api";
import { wrap } from "./api";

export const CONSENT_PATH = "/oauth/consent";

/** The opaque request from the page's address, or null when missing or obviously bad. */
export function consentRequestFrom(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const v = raw.trim();
  return v.length > 0 && v.length <= 4096 ? v : null;
}

export function getConsentRequest(client: ApiClient, request: string): Promise<ApiResult<OidcConsentRequestView>> {
  return wrap(() =>
    client.transport.request<OidcConsentRequestView>({
      method: "GET",
      path: "/v1/auth/oauth/consent",
      query: { request },
    }),
  );
}

export function decideConsent(
  client: ApiClient,
  request: string,
  decision: OidcConsentDecision,
): Promise<ApiResult<OidcConsentDecisionResponse>> {
  return wrap(() =>
    client.transport.request<OidcConsentDecisionResponse>({
      method: "POST",
      path: "/v1/auth/oauth/consent",
      body: { request, decision },
    }),
  );
}

/**
 * A failed read or decision that means "start again from the app": the
 * request expired, was tampered with, or the app is no longer a client
 * (identity answers 400/422 validation_failed with `details.request`).
 */
export function consentFailureIsExpired(r: ApiResult<unknown>): boolean {
  return !r.ok && (r.error.code === "validation_failed" || r.status === 400 || r.status === 422);
}

/** The server's own sentence for an expired or invalid request, when it sent one. */
export function consentFailureText(r: ApiResult<unknown>): string | null {
  if (r.ok) return null;
  const lines = (r.error.details as Record<string, unknown> | undefined)?.["request"];
  return Array.isArray(lines) && typeof lines[0] === "string" ? lines[0] : null;
}

/** Plain-language lines for each scope, in the order they should read. */
const SCOPE_TEXT: Record<string, { label: string; sub: string }> = {
  openid: { label: "Know it's you", sub: "Your SplitEco account id" },
  profile: { label: "See your name and photo", sub: "As they appear in SplitEco" },
  email: { label: "See your email address", sub: "The one you sign in with" },
  "splits.read": { label: "See your groups and balances", sub: "Groups, friends, expenses and who owes whom" },
  "splits.write": { label: "Add and edit expenses", sub: "Never settles up or moves money" },
};
const SCOPE_ORDER = ["openid", "profile", "email", "splits.read", "splits.write"];

export interface ScopeLine {
  scope: string;
  label: string;
  sub: string;
}

/** One line per scope asked for; unknown scopes still show, by name. */
export function scopeLines(scopes: readonly string[]): ScopeLine[] {
  const uniq = [...new Set(scopes)];
  uniq.sort((a, b) => {
    const ia = SCOPE_ORDER.indexOf(a);
    const ib = SCOPE_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  return uniq.map((scope) => ({ scope, ...(SCOPE_TEXT[scope] ?? { label: scope, sub: "Asked for by the app" }) }));
}

/** A short summary of a delegation's scopes for a list row. */
export function scopeSummary(scopes: readonly string[]): string {
  if (scopes.includes("splits.write")) return "Can see groups and add expenses";
  if (scopes.includes("splits.read")) return "Can see groups and balances";
  return "Sign-in only";
}

// ── Telling partner apps from AI assistants ─────────────────────────
// Both are delegations; a partner's clientId is the partner client's id
// (identity-worker's OAUTH_PARTNER_CLIENTS), an assistant's is the random id
// from MCP dynamic registration. The list route does not say which is which
// yet, so the console knows its sister apps by id, plus any app this device
// approved on the consent page (remembered with its name and icon).

export interface PartnerAppInfo {
  name: string;
  iconUrl: string | null;
}

/** Sister apps we run (their partner client ids). */
export const KNOWN_PARTNER_APPS: Record<string, PartnerAppInfo> = {
  cookpool: { name: "Cookpool", iconUrl: null },
  tripeco: { name: "Tripeco", iconUrl: null },
};

const STORE_KEY = "spliteco.partnerApps";

function readRemembered(): Record<string, PartnerAppInfo> {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    const v: unknown = raw ? JSON.parse(raw) : {};
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, PartnerAppInfo>) : {};
  } catch {
    return {};
  }
}

/** Remember an app approved here, so Connected apps can show its icon. */
export function rememberPartnerApp(client: OidcConsentRequestView["client"]): void {
  try {
    const all = readRemembered();
    all[client.id] = { name: client.name, iconUrl: client.iconUrl };
    window.localStorage.setItem(STORE_KEY, JSON.stringify(all));
  } catch {
    /* storage blocked: the known list still applies */
  }
}

/** Partner-app info for a delegation, or null when it's an assistant. */
export function partnerAppOf(
  d: Pick<Delegation, "clientId">,
  remembered: Record<string, PartnerAppInfo> = typeof window === "undefined" ? {} : readRemembered(),
): PartnerAppInfo | null {
  return remembered[d.clientId] ?? KNOWN_PARTNER_APPS[d.clientId] ?? null;
}

export function isPartnerDelegation(d: Pick<Delegation, "clientId">): boolean {
  return partnerAppOf(d) !== null;
}
