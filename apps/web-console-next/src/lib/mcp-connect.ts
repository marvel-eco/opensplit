/**
 * Connecting an AI assistant (adapted from Cookpool's console `assistants.ts`).
 *
 * - `/connect?req=<id>`: mcp-worker's `/authorize` sends the browser here.
 *   Signed in, the page reads who is asking (`GET {mcp}/connect/request`),
 *   shows the scope switches (read on and required, write off) and Allow /
 *   Deny. Allow mints a delegated token (identity's POST /v1/auth/delegations)
 *   and hands it to mcp-worker (`POST {mcp}/connect/complete`), which answers
 *   where to send the browser back to the assistant. Deny tells mcp-worker so.
 * - Account → AI assistants: the MCP server URL, how to add it, and the
 *   delegations with Disconnect and an allow-writes switch.
 *
 * Pure (no React, no SDK): calls are passed in, so flows are unit-testable.
 * mcp-worker's `/connect/*` is another origin, reached with plain `fetch` and
 * the person's session as the bearer (its CORS allows the console only).
 */

import type { ConnectRequestInfo } from "@saas/contracts/mcp-connect";
import type { ASSISTANT_DELEGATION_SCOPES } from "@saas/contracts/delegations";

/** The scopes an AI assistant can be given (never `splits.apps`, which is for partner apps). */
export type AssistantScope = (typeof ASSISTANT_DELEGATION_SCOPES)[number];

export type { ConnectRequestInfo };

// ── Scopes and the consent switches ────────────────────────────────

export interface ScopeRow {
  scope: AssistantScope;
  label: string;
  sub: string;
  /** Its switch's state when the page opens. */
  on: boolean;
  /** It can't be switched off (the assistant can do nothing without it). */
  required: boolean;
}

export const SCOPE_ROWS: readonly ScopeRow[] = [
  { scope: "splits.read", label: "See your groups, balances and expenses", sub: "Read only", on: true, required: true },
  {
    scope: "splits.write",
    label: "Add and edit expenses — you confirm each one",
    sub: "Also delete and comment on expenses. It never records payments.",
    on: false,
    required: false,
  },
];

export type ScopeSwitches = Readonly<Record<AssistantScope, boolean>>;

export function defaultSwitches(): ScopeSwitches {
  return Object.fromEntries(SCOPE_ROWS.map((r) => [r.scope, r.on])) as Record<AssistantScope, boolean>;
}

/** Flip one switch; a required one stays on. */
export function flipScope(switches: ScopeSwitches, scope: AssistantScope): ScopeSwitches {
  if (SCOPE_ROWS.find((r) => r.scope === scope)?.required) return switches;
  return { ...switches, [scope]: !switches[scope] };
}

/** The scopes switched on, in their stored order (required ones always). */
export function chosenScopes(switches: ScopeSwitches): AssistantScope[] {
  return SCOPE_ROWS.filter((r) => r.required || switches[r.scope]).map((r) => r.scope);
}

/** What the assistant may do, as a short phrase ("Read only", "Read and add expenses"). */
export function scopesText(scopes: readonly string[]): string {
  return scopes.includes("splits.write") ? "Read and add expenses" : "Read only";
}

// ── The request mcp-worker keeps ───────────────────────────────────

/** The `req` in the address, or null when there is none or it can't be one. */
export function connectReqFrom(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim();
  return /^[A-Za-z0-9_-]{16,128}$/.test(value) ? value : null;
}

export const CLIENT_NAME_MAX = 80;

/** The client's name as shown and stored: trimmed, at most 80, never empty. */
export function clientNameOf(info: Pick<ConnectRequestInfo, "clientName" | "clientId">): string {
  const name = (info.clientName ?? "").replace(/\s+/g, " ").trim() || (info.clientId ?? "").trim() || "An assistant";
  return Array.from(name).slice(0, CLIENT_NAME_MAX).join("");
}

/** `POST /v1/auth/delegations`'s body for this request and these switches. */
export function delegationRequest(info: ConnectRequestInfo, switches: ScopeSwitches) {
  return { scopes: chosenScopes(switches), clientName: clientNameOf(info), clientId: info.clientId, requestId: info.req };
}

// ── mcp-worker's /connect/* ────────────────────────────────────────

export type McpResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string; reason?: string; message: string };

export interface McpConnectApi {
  request(req: string): Promise<McpResult<ConnectRequestInfo>>;
  complete(body: { req: string; delegationId: string; token: string }): Promise<McpResult<{ redirectTo: string }>>;
  deny(req: string): Promise<McpResult<{ redirectTo: string }>>;
  disconnect(delegationId: string): Promise<McpResult<{ revokedGrants: number; delegationRevoked: boolean }>>;
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export function mcpConnectApi(origin: string, token: string | null, fetchImpl: FetchLike): McpConnectApi {
  const call = async <T>(path: string, init: RequestInit): Promise<McpResult<T>> => {
    let res: Response;
    try {
      res = await fetchImpl(`${origin}${path}`, { ...init, credentials: "omit", cache: "no-store" });
    } catch (e) {
      return { ok: false, status: 0, code: "network_error", message: (e as Error)?.message ?? "network unreachable" };
    }
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    const env = (body ?? {}) as { data?: T; error?: { code?: string; message?: string; details?: { reason?: unknown } } };
    if (res.ok && env.data !== undefined) return { ok: true, data: env.data };
    const reason = env.error?.details?.reason;
    return {
      ok: false,
      status: res.status,
      code: env.error?.code ?? "error",
      ...(typeof reason === "string" ? { reason } : {}),
      message: env.error?.message ?? `Request failed (${res.status})`,
    };
  };
  const auth: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  const post = <T>(path: string, body: unknown) =>
    call<T>(path, { method: "POST", headers: { "content-type": "application/json", ...auth }, body: JSON.stringify(body) });
  return {
    request: (req) => call(`/connect/request?req=${encodeURIComponent(req)}`, { method: "GET", headers: auth }),
    complete: (body) => post("/connect/complete", body),
    deny: (req) => post("/connect/deny", { req }),
    disconnect: (delegationId) => post("/connect/disconnect", { delegationId }),
  };
}

/** A refusal that means the request is gone (expired or used). */
export function isExpired(r: { ok: false; status: number; code: string; reason?: string }): boolean {
  return (r.status === 404 && (r.reason === "expired" || r.code === "not_found")) || r.status === 412;
}

/** Only a real address goes to `location.assign` (never `javascript:` or `data:`). */
export function safeRedirect(raw: unknown): string | null {
  if (typeof raw !== "string" || raw === "") return null;
  try {
    const url = new URL(raw);
    return ["javascript:", "data:", "vbscript:", "blob:", "file:"].includes(url.protocol) ? null : url.toString();
  } catch {
    return null;
  }
}

// ── Allow and Deny ─────────────────────────────────────────────────

export type IdentityResult<T> = { ok: true; data: T } | { ok: false; error: { message: string } };

export interface AllowDeps {
  createDelegation(body: ReturnType<typeof delegationRequest>): Promise<IdentityResult<{ delegation: { id: string }; token: string }>>;
  revokeDelegation(id: string): Promise<unknown>;
  complete: McpConnectApi["complete"];
  go(url: string): void;
}

export type ConnectOutcome =
  | { kind: "allowed"; redirectTo: string }
  | { kind: "denied"; redirectTo: string | null }
  | { kind: "expired" }
  | { kind: "failed"; message: string };

export const FAILED_TEXT = "Couldn't connect. Try again.";

/**
 * Allow: mint the delegation, hand it to mcp-worker, go where it says. When
 * the hand-off fails the new delegation is revoked again (best effort), so no
 * token is left that no assistant holds. The token is never stored.
 */
export async function allowFlow(deps: AllowDeps, info: ConnectRequestInfo, switches: ScopeSwitches): Promise<ConnectOutcome> {
  const minted = await deps.createDelegation(delegationRequest(info, switches));
  if (!minted.ok) return { kind: "failed", message: minted.error.message || FAILED_TEXT };
  const { delegation, token } = minted.data;
  const done = await deps.complete({ req: info.req, delegationId: delegation.id, token });
  const to = done.ok ? safeRedirect(done.data.redirectTo) : null;
  if (!done.ok || !to) {
    try {
      await deps.revokeDelegation(delegation.id);
    } catch {
      /* best effort: it expires unused */
    }
    if (!done.ok && isExpired(done)) return { kind: "expired" };
    return { kind: "failed", message: FAILED_TEXT };
  }
  deps.go(to);
  return { kind: "allowed", redirectTo: to };
}

/** Deny: mcp-worker answers where to send the browser (the client hears access_denied). */
export async function denyFlow(deps: { deny: McpConnectApi["deny"]; go(url: string): void }, req: string): Promise<ConnectOutcome> {
  const r = await deps.deny(req);
  if (!r.ok) return isExpired(r) ? { kind: "expired" } : { kind: "denied", redirectTo: null };
  const to = safeRedirect(r.data.redirectTo);
  if (to) deps.go(to);
  return { kind: "denied", redirectTo: to };
}

/**
 * Disconnect: mcp-worker ends its grant and revokes the delegation. If it
 * can't be reached, identity revokes the delegation directly (the token stops
 * working at the edge either way).
 */
export async function disconnectFlow(
  deps: { mcpDisconnect(id: string): Promise<McpResult<unknown>>; revokeDelegation(id: string): Promise<IdentityResult<unknown>> },
  id: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const r = await deps.mcpDisconnect(id);
  if (r.ok) return { ok: true };
  const fallback = await deps.revokeDelegation(id);
  return fallback.ok ? { ok: true } : { ok: false, message: "Couldn't disconnect. Try again." };
}
