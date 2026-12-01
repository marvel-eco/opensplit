import type { Env } from "../env.js";
import type { IdentityRepository } from "@saas/db/identity";
import { createSqlExecutor } from "@saas/db/d1";
import { createIdentityRepository } from "@saas/db/identity";
import { createAuthService } from "../services/auth.js";
import { errorResponse, successResponse, validationError } from "../http.js";
import { extractRequestContext } from "../request-context.js";
import { getConfiguredProvider } from "../oauth/providers.js";
import { verifyGoogleIdToken, type JwksFetcher } from "../oauth/google-id-token.js";
import { ensurePersonalOrg } from "../solo-mode.js";

/**
 * POST /v1/auth/oauth/google/id-token {credential} → {token, token_type, expires_at}
 *
 * The in-page Google sign-in (Google's bottom sheet on phones, a popup on
 * desktop). The browser never leaves the page; it posts the ID token Google
 * gave it. The redirect flow (start/callback) stays as the fallback.
 * A JSON POST is cross-origin-preflighted, so only allow-listed console
 * origins (api-edge CORS) can call it.
 */
export async function handleGoogleIdToken(
  request: Request,
  env: Env,
  requestId: string,
  deps?: { repo?: IdentityRepository; getKeys?: JwksFetcher; now?: () => Date },
): Promise<Response> {
  const cfg = getConfiguredProvider(env, "google");
  if (!cfg) return errorResponse("unsupported", "Google sign-in is not configured", 400, requestId);

  let body: { credential?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return validationError(requestId, { body: ["JSON body required"] });
  }
  const credential = body?.credential;
  if (typeof credential !== "string" || credential.length < 20 || credential.length > 8192) {
    return validationError(requestId, { credential: ["A Google ID token is required"] });
  }

  const now = deps?.now?.() ?? new Date();
  let identity;
  try {
    identity = await verifyGoogleIdToken(credential, cfg.clientId, now.getTime(), deps?.getKeys);
  } catch {
    return errorResponse("server_error", "Couldn't reach Google. Please try again.", 502, requestId);
  }
  if (!identity) return errorResponse("invalid_grant", "Google sign-in didn't verify. Please try again.", 401, requestId);

  if (!deps?.repo && !env.PLATFORM_DB) return errorResponse("server_error", "Unavailable", 500, requestId);
  const executor = deps?.repo ? null : createSqlExecutor(env.PLATFORM_DB!);
  try {
    const repo = deps?.repo ?? createIdentityRepository(executor!);
    const auth = createAuthService({ repo, now: () => now, ctx: extractRequestContext(request, requestId) });
    const result = await auth.loginWithOAuth({
      provider: "google",
      subject: identity.subject,
      email: identity.email,
      emailVerified: identity.emailVerified,
      displayName: identity.displayName,
      avatarUrl: identity.avatarUrl ?? null,
    });
    if ("error" in result) {
      const reason =
        result.error === "email_required" || result.error === "email_unverified" ? result.error : "server_error";
      return errorResponse(reason, reason, reason === "server_error" ? 500 : 400, requestId);
    }
    await ensurePersonalOrg(env, requestId, result.user);
    return successResponse(
      { token: result.token, token_type: "bearer", expires_at: result.expiresAt.toISOString() },
      requestId,
    );
  } finally {
    if (executor) await executor.dispose();
  }
}
