// HB-2 (spliteco-hub design §1–§3): SplitEco as an OpenID Connect provider for
// partner apps — authorization code + PKCE (S256) only.
//
//   GET  /.well-known/openid-configuration   discovery
//   GET  /oauth/authorize                    → 302 {console}/oauth/consent?request=…
//   GET  /v1/auth/oauth/consent?request=…    (session) what the console shows
//   POST /v1/auth/oauth/consent              (session) {request, decision} → {redirectTo}
//   POST /oauth/token                        authorization_code | refresh_token
//   GET  /oauth/userinfo                     Bearer <sps_dlg_…>
//   GET  /oauth/jwks                         the id token's public key
//
// The consent handoff contract is written out in @saas/contracts (oidc.ts).
//
// Tokens. The access token is a delegation (`sps_dlg_…`, services/delegations.ts)
// for the partner's clientId, with the scopes asked for ∩ the client's allowed
// ones, so api-edge's scope allowlist, revoke and expiry apply unchanged. A
// delegation lives DELEGATION_TTL_DAYS (90) and its refresh rotates the secret
// and restarts the 90 days; there is no separate short-lived token in that
// model, so `expires_in` is the delegation's remaining life, not one hour.
// The refresh token is a signed {delegation, client, hash of the current
// secret}: it only works while that secret is the live one, so each refresh
// retires the previous access AND refresh token, and a revoke ends both.
//
// Secrets and vars (env.ts): OAUTH_PARTNER_CLIENTS (oidc/clients.ts),
// OAUTH_ID_TOKEN_KEY (oidc/id-token.ts), OAUTH_STATE_SECRET (signs the consent
// request and the refresh token), OAUTH_ISSUER (else OAUTH_REDIRECT_BASE_URL),
// OAUTH_CONSENT_URL (else the first OAUTH_ALLOWED_CONSOLE_ORIGINS + /oauth/consent).

import type { Env } from "../env.js";
import type { SqlExecutor } from "@saas/db/d1";
import { createSqlExecutor } from "@saas/db/d1";
import type { DelegationsRepository, IdentityRepository, User } from "@saas/db/identity";
import { createDelegationsRepository, createIdentityRepository } from "@saas/db/identity";
import { DELEGATION_SCOPES } from "@saas/contracts/delegations";
import {
  OIDC_CONSENT_PATH,
  OIDC_CONSENT_REQUEST_TTL_SECONDS,
  OIDC_IDENTITY_SCOPES,
  type OidcConsentDecisionResponse,
  type OidcConsentRequestView,
} from "@saas/contracts";
import { hashSha256 } from "../crypto.js";
import { errorResponse, extractBearerToken, successResponse, validationError } from "../http.js";
import { delegationPublicId, parseDelegationPublicId, parseDelegationToken, userPublicId } from "../ids.js";
import { extractRequestContext } from "../request-context.js";
import { isValidChallenge, isValidVerifier } from "../oauth/native.js";
import { createDelegationService, isFailure } from "../services/delegations.js";
import { requireSessionUser, isServiceFailure } from "../services/session-user.js";
import { authenticateClient, findPartnerClient, isRegisteredRedirect, type PartnerClient } from "../oidc/clients.js";
import { issueCode, redeemCode } from "../oidc/codes.js";
import { signJson, verifyJson } from "../oidc/encoding.js";
import { loadSigningKey, signJwt } from "../oidc/id-token.js";

export const ID_TOKEN_TTL_SECONDS = 60 * 60;

export interface OidcDeps {
  db: SqlExecutor;
  repo: IdentityRepository;
  delegations: DelegationsRepository;
  now?: () => Date;
}

const CONSENT_PURPOSE = "oidc-consent";
const REFRESH_PURPOSE = "oidc-refresh";
const NO_STORE = { "cache-control": "no-store", pragma: "no-cache" };

// --- helpers -----------------------------------------------------------------

function issuer(env: Env): string | null {
  const base = (env.OAUTH_ISSUER || env.OAUTH_REDIRECT_BASE_URL || "").trim().replace(/\/+$/, "");
  return base || null;
}

function consentUrl(env: Env): string | null {
  if (env.OAUTH_CONSENT_URL?.trim()) return env.OAUTH_CONSENT_URL.trim();
  const origin = (env.OAUTH_ALLOWED_CONSOLE_ORIGINS ?? "").split(",")[0]?.trim().replace(/\/+$/, "");
  return origin ? origin + OIDC_CONSENT_PATH : null;
}

/** An OAuth-shaped error body ({error, error_description}), never cached. */
function oauthError(error: string, description: string, status: number, extra: Record<string, string> = {}): Response {
  return Response.json({ error, error_description: description }, { status, headers: { ...NO_STORE, ...extra } });
}

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { location, ...NO_STORE } });
}

function withParams(base: string, params: Record<string, string | null | undefined>): string {
  const url = new URL(base);
  for (const [k, v] of Object.entries(params)) if (typeof v === "string") url.searchParams.set(k, v);
  return url.toString();
}

/** What the consent request carries, signed: the authorize parameters that matter later. */
interface ConsentRequest {
  clientId: string;
  redirectUri: string;
  scopes: string[];
  state: string | null;
  nonce: string | null;
  challenge: string;
}

async function readConsentRequest(env: Env, raw: unknown, now: Date): Promise<ConsentRequest | null> {
  if (typeof raw !== "string" || raw.length > 8192 || !env.OAUTH_STATE_SECRET) return null;
  const p = await verifyJson(raw, env.OAUTH_STATE_SECRET, CONSENT_PURPOSE);
  if (!p || typeof p.exp !== "number" || p.exp <= now.getTime()) return null;
  if (typeof p.c !== "string" || typeof p.r !== "string" || typeof p.pc !== "string" || !Array.isArray(p.s)) return null;
  return {
    clientId: p.c,
    redirectUri: p.r,
    scopes: p.s.filter((s): s is string => typeof s === "string"),
    state: typeof p.st === "string" ? p.st : null,
    nonce: typeof p.n === "string" ? p.n : null,
    challenge: p.pc,
  };
}

/**
 * The scopes to grant: the identity scopes asked for, plus the delegation
 * scopes asked for ∩ the client's allowed ones. Null when `openid` is missing
 * or no delegation scope is left (a delegation needs at least one).
 */
export function grantableScopes(requested: string, client: PartnerClient): string[] | null {
  const asked = new Set(requested.split(" ").filter(Boolean));
  if (!asked.has("openid")) return null;
  const identity = OIDC_IDENTITY_SCOPES.filter((s) => asked.has(s));
  const delegation = DELEGATION_SCOPES.filter((s) => asked.has(s) && client.allowedScopes.includes(s));
  if (delegation.length === 0) return null;
  return [...identity, ...delegation];
}

function claimsFor(user: User): Record<string, unknown> {
  const picture = user.avatarUrl && user.avatarUrl.startsWith("https://") ? user.avatarUrl : undefined;
  return {
    sub: userPublicId(user.id),
    email: user.email,
    // Every SplitEco account's email was proven at sign-up (code or provider).
    email_verified: true,
    name: user.displayName ?? user.email.split("@")[0],
    ...(picture ? { picture } : {}),
  };
}

async function withDb(env: Env, deps: OidcDeps | undefined, work: (d: Required<OidcDeps>) => Promise<Response>): Promise<Response> {
  if (deps) return work({ ...deps, now: deps.now ?? (() => new Date()) });
  if (!env.PLATFORM_DB) return oauthError("server_error", "Database not configured", 503);
  const executor = createSqlExecutor(env.PLATFORM_DB);
  try {
    return await work({
      db: executor,
      repo: createIdentityRepository(executor),
      delegations: createDelegationsRepository(executor),
      now: () => new Date(),
    });
  } finally {
    await executor.dispose();
  }
}

// --- discovery and keys ------------------------------------------------------

export async function handleOidcDiscovery(env: Env): Promise<Response> {
  const iss = issuer(env);
  if (!iss) return oauthError("server_error", "Issuer not configured", 503);
  const key = await loadSigningKey(env.OAUTH_ID_TOKEN_KEY);
  return Response.json(
    {
      issuer: iss,
      authorization_endpoint: `${iss}/oauth/authorize`,
      token_endpoint: `${iss}/oauth/token`,
      userinfo_endpoint: `${iss}/oauth/userinfo`,
      jwks_uri: `${iss}/oauth/jwks`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      subject_types_supported: ["public"],
      id_token_signing_alg_values_supported: [key?.alg ?? "ES256"],
      scopes_supported: [...OIDC_IDENTITY_SCOPES, ...DELEGATION_SCOPES],
      claims_supported: ["sub", "iss", "aud", "exp", "iat", "auth_time", "nonce", "email", "email_verified", "name", "picture"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post", "none"],
    },
    { headers: { "cache-control": "public, max-age=300" } },
  );
}

export async function handleOidcJwks(env: Env): Promise<Response> {
  const key = await loadSigningKey(env.OAUTH_ID_TOKEN_KEY);
  return Response.json({ keys: key ? [key.publicJwk] : [] }, { headers: { "cache-control": "public, max-age=300" } });
}

// --- authorize ---------------------------------------------------------------

export async function handleOidcAuthorize(request: Request, env: Env, now: Date = new Date()): Promise<Response> {
  const q = new URL(request.url).searchParams;
  const client = findPartnerClient(env.OAUTH_PARTNER_CLIENTS, q.get("client_id"));
  // An unknown client or an unregistered redirect_uri is never redirected to.
  if (!client) return oauthError("invalid_client", "Unknown client_id", 400);
  const redirectUri = q.get("redirect_uri");
  if (!isRegisteredRedirect(client, redirectUri)) {
    return oauthError("invalid_request", "redirect_uri is not registered for this client", 400);
  }
  const state = q.get("state");
  const fail = (error: string, description: string) =>
    redirect(withParams(redirectUri, { error, error_description: description, state }));

  if (q.get("response_type") !== "code") return fail("unsupported_response_type", "Only response_type=code is supported");
  if (q.get("code_challenge_method") !== "S256" || !isValidChallenge(q.get("code_challenge"))) {
    return fail("invalid_request", "PKCE is required: code_challenge with code_challenge_method=S256");
  }
  const scopes = grantableScopes(q.get("scope") ?? "", client);
  if (!scopes) return fail("invalid_scope", "scope must include openid and at least one scope this client is allowed");
  const nonce = q.get("nonce");
  if ((nonce && nonce.length > 256) || (state && state.length > 1024)) return fail("invalid_request", "state or nonce is too long");

  const target = consentUrl(env);
  if (!target || !env.OAUTH_STATE_SECRET) return fail("server_error", "Sign in with SplitEco is not configured");
  const signed = await signJson(
    {
      c: client.clientId,
      r: redirectUri,
      s: scopes,
      st: state,
      n: nonce,
      pc: q.get("code_challenge"),
      exp: now.getTime() + OIDC_CONSENT_REQUEST_TTL_SECONDS * 1000,
    },
    env.OAUTH_STATE_SECRET,
    CONSENT_PURPOSE,
  );
  return redirect(withParams(target, { request: signed }));
}

// --- consent (the console, HB-3) ---------------------------------------------

async function consentContext(
  request: Request,
  env: Env,
  requestId: string,
  d: Required<OidcDeps>,
  raw: unknown,
): Promise<{ userId: string; req: ConsentRequest; client: PartnerClient } | Response> {
  const who = await requireSessionUser(d.repo, extractBearerToken(request), d.now(), "Apps are approved from a signed-in session");
  if (isServiceFailure(who)) return errorResponse(who.code, who.message, who.status, requestId, who.details);
  const req = await readConsentRequest(env, raw, d.now());
  if (!req) return validationError(requestId, { request: ["This sign-in request has expired. Go back to the app and try again."] });
  const client = findPartnerClient(env.OAUTH_PARTNER_CLIENTS, req.clientId);
  if (!client || !isRegisteredRedirect(client, req.redirectUri)) {
    return validationError(requestId, { request: ["This app is no longer connected to SplitEco."] });
  }
  return { userId: who.userId, req, client };
}

export async function handleOidcConsentView(request: Request, env: Env, requestId: string, deps?: OidcDeps): Promise<Response> {
  return withDb(env, deps, async (d) => {
    const ctx = await consentContext(request, env, requestId, d, new URL(request.url).searchParams.get("request"));
    if (ctx instanceof Response) return ctx;
    return successResponse<OidcConsentRequestView>(
      {
        client: { id: ctx.client.clientId, name: ctx.client.name, iconUrl: ctx.client.iconUrl },
        scopes: ctx.req.scopes,
        redirectOrigin: new URL(ctx.req.redirectUri).origin,
      },
      requestId,
    );
  });
}

export async function handleOidcConsentDecision(request: Request, env: Env, requestId: string, deps?: OidcDeps): Promise<Response> {
  let body: { request?: unknown; decision?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return validationError(requestId, { body: ["JSON body required"] });
  }
  if (body?.decision !== "approve" && body?.decision !== "deny") {
    return validationError(requestId, { decision: ["Must be approve or deny"] });
  }
  return withDb(env, deps, async (d) => {
    const ctx = await consentContext(request, env, requestId, d, body.request);
    if (ctx instanceof Response) return ctx;
    const { req } = ctx;
    if (body.decision === "deny") {
      return successResponse<OidcConsentDecisionResponse>(
        { redirectTo: withParams(req.redirectUri, { error: "access_denied", state: req.state }) },
        requestId,
      );
    }
    const now = d.now();
    const code = await issueCode(
      d.db,
      req.challenge,
      {
        userId: ctx.userId,
        clientId: req.clientId,
        redirectUri: req.redirectUri,
        scopes: req.scopes,
        nonce: req.nonce,
        authTime: Math.floor(now.getTime() / 1000),
      },
      now,
    );
    return successResponse<OidcConsentDecisionResponse>(
      { redirectTo: withParams(req.redirectUri, { code, state: req.state }) },
      requestId,
    );
  });
}

// --- token -------------------------------------------------------------------

function clientCredentials(request: Request, form: URLSearchParams): { id: string | null; secret: string | null } | null {
  const header = request.headers.get("authorization");
  if (header?.startsWith("Basic ")) {
    try {
      const decoded = atob(header.slice(6).trim());
      const i = decoded.indexOf(":");
      if (i < 0) return null;
      return { id: decodeURIComponent(decoded.slice(0, i)), secret: decodeURIComponent(decoded.slice(i + 1)) };
    } catch {
      return null;
    }
  }
  return { id: form.get("client_id"), secret: form.get("client_secret") };
}

function tokenBody(
  minted: { token: string; delegation: { id: string; expiresAt: string; scopes: string[] } },
  refreshToken: string,
  now: Date,
  extra: Record<string, unknown> = {},
): Response {
  return Response.json(
    {
      access_token: minted.token,
      token_type: "Bearer",
      expires_in: Math.max(0, Math.floor((Date.parse(minted.delegation.expiresAt) - now.getTime()) / 1000)),
      refresh_token: refreshToken,
      scope: minted.delegation.scopes.join(" "),
      ...extra,
    },
    { headers: NO_STORE },
  );
}

async function refreshTokenFor(env: Env, clientId: string, delegationId: string, accessToken: string): Promise<string> {
  const secret = parseDelegationToken(accessToken)!.secret;
  return signJson({ d: delegationId, c: clientId, h: await hashSha256(secret) }, env.OAUTH_STATE_SECRET!, REFRESH_PURPOSE);
}

export async function handleOidcToken(request: Request, env: Env, requestId: string, deps?: OidcDeps): Promise<Response> {
  let form: URLSearchParams;
  try {
    form = new URLSearchParams(await request.text());
  } catch {
    return oauthError("invalid_request", "Form body required", 400);
  }
  const creds = clientCredentials(request, form);
  const client = creds ? findPartnerClient(env.OAUTH_PARTNER_CLIENTS, creds.id) : null;
  if (!creds || !client || !(await authenticateClient(client, creds.secret))) {
    return oauthError("invalid_client", "Client authentication failed", 401, { "www-authenticate": 'Basic realm="spliteco"' });
  }
  if (!env.OAUTH_STATE_SECRET) return oauthError("server_error", "Sign in with SplitEco is not configured", 503);
  const grantType = form.get("grant_type");

  if (grantType === "authorization_code") {
    const code = form.get("code");
    const redirectUri = form.get("redirect_uri");
    const verifier = form.get("code_verifier");
    if (!code || !redirectUri || !isValidVerifier(verifier)) {
      return oauthError("invalid_request", "code, redirect_uri and code_verifier are required", 400);
    }
    const key = await loadSigningKey(env.OAUTH_ID_TOKEN_KEY);
    const iss = issuer(env);
    if (!key || !iss) return oauthError("server_error", "Sign in with SplitEco is not configured", 503);

    return withDb(env, deps, async (d) => {
      const now = d.now();
      const redeemed = await redeemCode(d.db, { code, clientId: client.clientId, redirectUri, verifier }, now);
      if (!redeemed.ok) return oauthError("invalid_grant", "The authorization code is invalid, expired or already used", 400);
      const { grant } = redeemed;
      const user = await d.repo.getUserById(grant.userId);
      if (!user.ok || user.value.status !== "active") return oauthError("invalid_grant", "The account is not available", 400);

      const service = createDelegationService({
        repo: d.repo,
        delegations: d.delegations,
        now: d.now,
        ctx: extractRequestContext(request, requestId),
      });
      const minted = await service.createForPartner(grant.userId, { clientId: client.clientId, clientName: client.name, scopes: grant.scopes });
      if (isFailure(minted)) return oauthError("server_error", "Could not issue a token", 500);

      const iat = Math.floor(now.getTime() / 1000);
      const idToken = await signJwt(key, {
        iss,
        aud: client.clientId,
        iat,
        exp: iat + ID_TOKEN_TTL_SECONDS,
        auth_time: grant.authTime,
        ...(grant.nonce ? { nonce: grant.nonce } : {}),
        ...claimsFor(user.value),
      });
      const refresh = await refreshTokenFor(env, client.clientId, minted.delegation.id, minted.token);
      return tokenBody(minted, refresh, now, { id_token: idToken });
    });
  }

  if (grantType === "refresh_token") {
    const raw = form.get("refresh_token");
    const payload = raw ? await verifyJson(raw, env.OAUTH_STATE_SECRET, REFRESH_PURPOSE) : null;
    const invalid = () => oauthError("invalid_grant", "The refresh token is invalid, revoked or expired", 400);
    if (!payload || payload.c !== client.clientId || typeof payload.d !== "string" || typeof payload.h !== "string") return invalid();
    const uuid = parseDelegationPublicId(payload.d);
    if (!uuid) return invalid();
    const hash = payload.h;
    return withDb(env, deps, async (d) => {
      const now = d.now();
      // Only the current secret's refresh token works: a rotated one finds no row.
      const found = await d.delegations.getWithUserByIdAndTokenHash(uuid.toLowerCase(), hash);
      if (!found.ok) return invalid();
      const dlg = found.value.delegation;
      if (dlg.clientId !== client.clientId || dlg.revokedAt !== null || dlg.expiresAt.getTime() <= now.getTime()) return invalid();
      const service = createDelegationService({
        repo: d.repo,
        delegations: d.delegations,
        now: d.now,
        ctx: extractRequestContext(request, requestId),
      });
      const minted = await service.refresh(delegationPublicId(dlg.id));
      if (isFailure(minted)) return invalid();
      const refresh = await refreshTokenFor(env, client.clientId, minted.delegation.id, minted.token);
      return tokenBody(minted, refresh, now);
    });
  }

  return oauthError("unsupported_grant_type", "grant_type must be authorization_code or refresh_token", 400);
}

// --- userinfo ----------------------------------------------------------------

export async function handleOidcUserinfo(request: Request, env: Env, deps?: OidcDeps): Promise<Response> {
  const unauthorized = () =>
    oauthError("invalid_token", "The access token is invalid, revoked or expired", 401, { "www-authenticate": 'Bearer error="invalid_token"' });
  const token = extractBearerToken(request);
  const parsed = token ? parseDelegationToken(token) : null;
  if (!parsed) return unauthorized();
  return withDb(env, deps, async (d) => {
    const found = await d.delegations.getWithUserByIdAndTokenHash(parsed.delegationId, await hashSha256(parsed.secret));
    if (!found.ok) return unauthorized();
    const { delegation, user } = found.value;
    if (delegation.revokedAt !== null || delegation.expiresAt.getTime() <= d.now().getTime()) return unauthorized();
    // Only a partner app's token reads userinfo; an assistant's does not.
    if (!findPartnerClient(env.OAUTH_PARTNER_CLIENTS, delegation.clientId)) return unauthorized();
    return Response.json(claimsFor(user), { headers: NO_STORE });
  });
}
