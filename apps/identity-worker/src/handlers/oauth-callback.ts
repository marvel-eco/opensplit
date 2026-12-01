import type { Env } from "../env.js";
import type { IdentityRepository } from "@saas/db/identity";
import { createSqlExecutor } from "@saas/db/d1";
import { createIdentityRepository } from "@saas/db/identity";
import { createAuthService } from "../services/auth.js";
import { errorResponse } from "../http.js";
import { extractRequestContext } from "../request-context.js";
import { clearStateCookie, hasStateCookie } from "../oauth/cookies.js";
import {
  buildProviderRedirectUri,
  getFallbackConsoleCallback,
  getStateSecret,
  isAllowedReturnTo,
  isLocalEnv,
} from "../oauth/config.js";
import { getConfiguredProvider, type OAuthProvider } from "../oauth/providers.js";
import { verifyState } from "../oauth/state.js";
import { ensurePersonalOrg } from "../solo-mode.js";
import type { SqlExecutor } from "@saas/db/d1";
import { issueNativeCode, nativeRedirect } from "../oauth/native.js";

const CALLBACK_RE = /^\/v1\/auth\/oauth\/([^/]+)\/callback$/;

export interface HandleOAuthCallbackDeps {
  /** Injectable repository for unit tests (production path builds from the D1 binding). */
  repo?: IdentityRepository;
  /** Injectable provider override for unit tests (avoids real provider HTTP). */
  provider?: OAuthProvider;
  /** MB-3: where native sign-in codes are stored (tests); defaults to PLATFORM_DB. */
  nativeDb?: SqlExecutor;
}

/**
 * GET /v1/auth/oauth/{provider}/callback?code&state
 *
 * Completes an OAuth login. Verifies the signed `state` and the double-submit
 * cookie, exchanges the code, resolves/links/creates the user, issues a
 * session, and 302s back to the validated `return_to` with the token in the
 * URL fragment. All terminal outcomes also clear the state cookie.
 */
export async function handleOAuthCallback(
  request: Request,
  env: Env,
  requestId: string,
  deps?: HandleOAuthCallbackDeps,
): Promise<Response> {
  const url = new URL(request.url);
  const providerId = CALLBACK_RE.exec(url.pathname)?.[1];
  const secure = !isLocalEnv(env);

  // The flow's nonce, once known, so we clear exactly its cookie.
  let flowNonce: string | undefined;

  // Redirect to the (already-validated) console target with a result fragment,
  // always clearing the one-time state cookie.
  let redirectToConsole = function (returnTo: string, fragment: string): Response {
    const headers = new Headers();
    headers.set("location", `${returnTo}#${fragment}`);
    headers.set("cache-control", "no-store");
    headers.append("set-cookie", clearStateCookie(secure, flowNonce));
    return new Response(null, { status: 302, headers });
  };

  // A failure we can't tie to a trusted return target still lands the person
  // on the console's sign-in error screen (with "Try again"), not raw JSON.
  const fail = (reason: string, returnTo?: string): Response => {
    const target = returnTo ?? getFallbackConsoleCallback(env);
    if (!target) return errorResponse("bad_request", "OAuth state verification failed", 400, requestId);
    return redirectToConsole(target, `error=${reason}`);
  };

  const stateSecret = getStateSecret(env);
  const stateParam = url.searchParams.get("state");
  if (!providerId || !stateSecret || !stateParam) {
    return fail("state_invalid");
  }

  // Check the signature first, expiry second, so an expired-but-genuine state
  // can still send the person back to the console they came from.
  const state = await verifyState(stateParam, stateSecret, Date.now(), { allowExpired: true });
  if (!state || state.p !== providerId || !isAllowedReturnTo(state.r, env)) {
    return fail("state_invalid");
  }
  flowNonce = state.n;
  if (state.exp <= Date.now()) {
    return fail("state_expired", state.r);
  }

  // Double-submit: this browser must hold the cookie for this flow's nonce.
  // Missing when the sign-in started in another browser — typically an in-app
  // browser (WhatsApp, Instagram) whose cookie jar Safari never sees.
  if (!hasStateCookie(request, state.n)) {
    return fail("state_mismatch", state.r);
  }

  // MB-3: a native sign-in returns to the phone app, never with a token.
  const native = state.c;
  if (native) {
    const toConsole = redirectToConsole;
    redirectToConsole = (returnTo: string, fragment: string): Response => {
      const err = new URLSearchParams(fragment).get("error");
      if (!err) return toConsole(returnTo, fragment);
      const headers = new Headers();
      headers.set("location", nativeRedirect(env.NATIVE_AUTH_REDIRECT, { error: err }));
      headers.set("cache-control", "no-store");
      headers.append("set-cookie", clearStateCookie(secure, flowNonce));
      return new Response(null, { status: 302, headers });
    };
  }

  // The user denied access (or the provider reported an error).
  const providerError = url.searchParams.get("error");
  if (providerError) {
    return redirectToConsole(state.r, `error=${encodeURIComponent(providerError)}`);
  }

  const code = url.searchParams.get("code");
  if (!code) {
    return redirectToConsole(state.r, "error=missing_code");
  }

  const cfg = getConfiguredProvider(env, providerId);
  const redirectUri = buildProviderRedirectUri(env, providerId);
  if (!cfg || !redirectUri) {
    return redirectToConsole(state.r, "error=provider_unavailable");
  }
  const provider = deps?.provider ?? cfg.provider;

  // Exchange the code and fetch the provider identity.
  let identity;
  try {
    const accessToken = await provider.exchangeCode({
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      code,
      redirectUri,
    });
    if (!accessToken) return redirectToConsole(state.r, "error=exchange_failed");
    identity = await provider.fetchIdentity(accessToken);
    if (!identity) return redirectToConsole(state.r, "error=identity_failed");
  } catch {
    return redirectToConsole(state.r, "error=oauth_failed");
  }

  if (!deps?.repo && !env.PLATFORM_DB) {
    return redirectToConsole(state.r, "error=server_error");
  }

  const executor = deps?.repo ? null : createSqlExecutor(env.PLATFORM_DB!);
  try {
    const repo = deps?.repo ?? createIdentityRepository(executor!);
    const ctx = extractRequestContext(request, requestId);
    const auth = createAuthService({ repo, now: () => new Date(), ctx });
    const result = await auth.loginWithOAuth({
      provider: providerId,
      subject: identity.subject,
      email: identity.email,
      emailVerified: identity.emailVerified,
      displayName: identity.displayName,
      avatarUrl: identity.avatarUrl ?? null,
    });

    if ("error" in result) {
      const reason =
        result.error === "email_required" || result.error === "email_unverified"
          ? result.error
          : "server_error";
      return redirectToConsole(state.r, `error=${reason}`);
    }

    // M0 / Solo profile: provision the user's invisible personal workspace
    // before handing the token back to the console. No-op off the profile.
    await ensurePersonalOrg(env, requestId, result.user);

    if (native) {
      const db = deps?.nativeDb ?? executor;
      if (!db) return redirectToConsole(state.r, "error=server_error");
      const code = await issueNativeCode(
        db,
        native,
        { token: result.token, expiresAt: result.expiresAt.toISOString() },
        new Date(),
      );
      const headers = new Headers();
      headers.set("location", nativeRedirect(env.NATIVE_AUTH_REDIRECT, { code }));
      headers.set("cache-control", "no-store");
      headers.append("set-cookie", clearStateCookie(secure, flowNonce));
      return new Response(null, { status: 302, headers });
    }

    const fragment =
      `token=${encodeURIComponent(result.token)}` +
      `&token_type=bearer` +
      `&expires_at=${encodeURIComponent(result.expiresAt.toISOString())}`;
    return redirectToConsole(state.r, fragment);
  } catch {
    return redirectToConsole(state.r, "error=server_error");
  } finally {
    if (executor) await executor.dispose();
  }
}
