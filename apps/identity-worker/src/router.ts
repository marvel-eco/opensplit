import { handleDeleteAccount } from "./handlers/delete-account.js";
import type { Env } from "./env.js";
import { handleHealth } from "./handlers/health.js";
import { handleLoginStart } from "./handlers/login-start.js";
import { handleLoginComplete } from "./handlers/login-complete.js";
import { handleSession } from "./handlers/session.js";
import { handleResolveBearer } from "./handlers/resolve-bearer.js";
import { handleLogout } from "./handlers/logout.js";
import { handleSecurityEvents } from "./handlers/security-events.js";
import { handleProfile } from "./handlers/profile.js";
import { handleOAuthProviders } from "./handlers/oauth-providers.js";
import { handleOAuthStart } from "./handlers/oauth-start.js";
import { handleOAuthCallback } from "./handlers/oauth-callback.js";
import { handleNativeExchange } from "./handlers/native-exchange.js";
import { handlePhoneMethods, handlePhoneSms } from "./handlers/phone.js";
import { handleEmailComplete, handleEmailStart } from "./handlers/email.js";
import { handleGoogleLink, handleGoogleUnlink, handleLinkedIdentities } from "./handlers/google-link.js";
import { handleGoogleIdToken } from "./handlers/google-id-token.js";
import { handleCreateApiKey, handleListApiKeys, handleRevokeApiKey } from "./handlers/api-key-admin.js";
import {
  handleCreateDelegation,
  handleInternalRefreshDelegation,
  handleListDelegations,
  handleRevokeDelegation,
  handleUpdateDelegation,
} from "./handlers/delegations.js";
import {
  handleOidcAuthorize,
  handleOidcConsentDecision,
  handleOidcConsentView,
  handleOidcDiscovery,
  handleOidcJwks,
  handleOidcToken,
  handleOidcUserinfo,
} from "./handlers/oidc.js";
import { errorResponse, notFound, methodNotAllowed } from "./http.js";

const ORG_API_KEYS_RE = /^\/v1\/organizations\/[^/]+\/api-keys$/;
const ORG_API_KEY_ID_RE = /^\/v1\/organizations\/[^/]+\/api-keys\/[^/]+$/;
const OAUTH_START_RE = /^\/v1\/auth\/oauth\/[^/]+\/start$/;
const OAUTH_CALLBACK_RE = /^\/v1\/auth\/oauth\/[^/]+\/callback$/;
const DELEGATION_ID_RE = /^\/v1\/auth\/delegations\/[^/]+$/;
import { generateRequestId } from "./ids.js";

const REQUEST_ID_RE = /^[\w-]{1,128}$/;

function resolveRequestId(request: Request): string {
  const header = request.headers.get("x-request-id");
  if (header && REQUEST_ID_RE.test(header)) return header;
  return generateRequestId();
}

export async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const requestId = resolveRequestId(request);

  try {
    if (url.pathname === "/health" && request.method === "GET") {
      return handleHealth(env, requestId);
    }

    if (url.pathname === "/v1/auth/login/start") {
      if (request.method !== "POST") return methodNotAllowed(requestId);
      return handleLoginStart(request, env, requestId);
    }

    if (url.pathname === "/v1/auth/login/complete") {
      if (request.method !== "POST") return methodNotAllowed(requestId);
      return handleLoginComplete(request, env, requestId);
    }

    if (url.pathname === "/v1/auth/session") {
      if (request.method !== "GET") return methodNotAllowed(requestId);
      return handleSession(request, env, requestId);
    }

    if (url.pathname === "/v1/auth/resolve") {
      if (request.method !== "GET") return methodNotAllowed(requestId);
      return handleResolveBearer(request, env, requestId);
    }

    if (url.pathname === "/v1/auth/logout") {
      if (request.method !== "POST") return methodNotAllowed(requestId);
      return handleLogout(request, env, requestId);
    }

    if (url.pathname === "/v1/auth/security-events") {
      if (request.method !== "GET") return methodNotAllowed(requestId);
      return handleSecurityEvents(request, env, requestId);
    }

    if (url.pathname === "/v1/auth/profile") {
      if (request.method === "DELETE") return handleDeleteAccount(request, env, requestId);
      if (request.method !== "GET" && request.method !== "PATCH") return methodNotAllowed(requestId);
      return handleProfile(request, env, requestId);
    }

    // OAuth sign-in (pre-organization, identity-owned). Browser-redirect flow.
    if (url.pathname === "/v1/auth/oauth/providers") {
      if (request.method !== "GET") return methodNotAllowed(requestId);
      return handleOAuthProviders(env, requestId);
    }

    if (OAUTH_START_RE.test(url.pathname)) {
      if (request.method !== "GET") return methodNotAllowed(requestId);
      return handleOAuthStart(request, env, requestId);
    }

    if (OAUTH_CALLBACK_RE.test(url.pathname)) {
      if (request.method !== "GET") return methodNotAllowed(requestId);
      return handleOAuthCallback(request, env, requestId);
    }

    // phone-sign-in PS-7: link Google to your account.
    if (url.pathname === "/v1/auth/identities") {
      if (request.method !== "GET") return methodNotAllowed(requestId);
      return handleLinkedIdentities(request, env, requestId);
    }
    if (url.pathname === "/v1/auth/oauth/google/link") {
      if (request.method === "POST") return handleGoogleLink(request, env, requestId);
      if (request.method === "DELETE") return handleGoogleUnlink(request, env, requestId);
      return methodNotAllowed(requestId);
    }

    // phone-sign-in PS-6: add or change your email, proved by a code.
    if (url.pathname === "/v1/auth/email/start") {
      if (request.method !== "POST") return methodNotAllowed(requestId);
      return handleEmailStart(request, env, requestId);
    }
    if (url.pathname === "/v1/auth/email/complete") {
      if (request.method !== "POST") return methodNotAllowed(requestId);
      return handleEmailComplete(request, env, requestId);
    }

    // phone-sign-in PS-2: sign in or sign up with a phone number.
    if (url.pathname === "/v1/auth/phone/methods") {
      if (request.method !== "GET") return methodNotAllowed(requestId);
      return handlePhoneMethods(env, requestId);
    }
    if (url.pathname === "/v1/auth/phone/sms") {
      if (request.method !== "POST") return methodNotAllowed(requestId);
      return handlePhoneSms(request, env, requestId);
    }

    // In-page Google sign-in (bottom sheet / popup): verify the ID token.
    if (url.pathname === "/v1/auth/oauth/google/id-token") {
      if (request.method !== "POST") return methodNotAllowed(requestId);
      return handleGoogleIdToken(request, env, requestId);
    }

    // MB-3: the phone app trades its single-use sign-in code for a session.
    if (url.pathname === "/v1/auth/native/exchange") {
      if (request.method !== "POST") return methodNotAllowed(requestId);
      return handleNativeExchange(request, env, requestId);
    }

    // HB-2: Sign in with SplitEco — the OIDC provider for partner apps.
    if (url.pathname === "/.well-known/openid-configuration") {
      if (request.method !== "GET") return methodNotAllowed(requestId);
      return handleOidcDiscovery(env);
    }
    if (url.pathname === "/oauth/jwks") {
      if (request.method !== "GET") return methodNotAllowed(requestId);
      return handleOidcJwks(env);
    }
    if (url.pathname === "/oauth/authorize") {
      if (request.method !== "GET") return methodNotAllowed(requestId);
      return handleOidcAuthorize(request, env);
    }
    if (url.pathname === "/oauth/token") {
      if (request.method !== "POST") return methodNotAllowed(requestId);
      return handleOidcToken(request, env, requestId);
    }
    if (url.pathname === "/oauth/userinfo") {
      if (request.method !== "GET" && request.method !== "POST") return methodNotAllowed(requestId);
      return handleOidcUserinfo(request, env);
    }
    // The console's consent screen (HB-3): a signed-in session only.
    if (url.pathname === "/v1/auth/oauth/consent") {
      if (request.method === "GET") return handleOidcConsentView(request, env, requestId);
      if (request.method === "POST") return handleOidcConsentDecision(request, env, requestId);
      return methodNotAllowed(requestId);
    }

    // Delegated tokens for assistants: a signed-in session only.
    if (url.pathname === "/v1/auth/delegations") {
      if (request.method === "POST") return handleCreateDelegation(request, env, requestId);
      if (request.method === "GET") return handleListDelegations(request, env, requestId);
      return methodNotAllowed(requestId);
    }

    if (DELEGATION_ID_RE.test(url.pathname)) {
      if (request.method === "DELETE") return handleRevokeDelegation(request, env, requestId);
      // Look only / Add & edit.
      if (request.method === "PATCH") return handleUpdateDelegation(request, env, requestId);
      return methodNotAllowed(requestId);
    }

    // Internal: mcp-worker rotates a delegated token. Service-binding only,
    // and the caller names itself (handlers/delegations.ts); the 404 comes
    // before the method is looked at. api-edge routes nothing under /v1/internal/.
    if (url.pathname === "/v1/internal/delegations/refresh") {
      if (request.method !== "POST") return notFound(requestId, url.pathname);
      return handleInternalRefreshDelegation(request, env, requestId);
    }

    // API-key admin routes (forwarded from api-edge)
    if (ORG_API_KEYS_RE.test(url.pathname)) {
      if (request.method === "POST") return handleCreateApiKey(request, env, requestId);
      if (request.method === "GET") return handleListApiKeys(request, env, requestId);
      return methodNotAllowed(requestId);
    }

    if (ORG_API_KEY_ID_RE.test(url.pathname)) {
      if (request.method === "DELETE") return handleRevokeApiKey(request, env, requestId);
      return methodNotAllowed(requestId);
    }

    return notFound(requestId, url.pathname);
  } catch {
    return errorResponse("internal_error", "An unexpected error occurred", 500, requestId);
  }
}
