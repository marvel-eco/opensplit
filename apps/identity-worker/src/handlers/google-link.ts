/**
 * Link Google to your account (epic phone-sign-in, PS-7), so "Continue with
 * Google" signs in to it.
 *
 * GET    /v1/auth/identities          → which sign-in providers are linked
 * POST   /v1/auth/oauth/google/link   {credential}: link the Google account in this ID token
 * DELETE /v1/auth/oauth/google/link   → unlink Google (the phone always remains)
 *
 * An account is linked to one Google account: a second gets `google_linked`.
 * Linking a Google account with a verified email also gives an account with no
 * email that address, when no other account has it: Google has proved it.
 */
import type { Env } from "../env.js";
import type { IdentityRepository, User } from "@saas/db/identity";
import type { GoogleLinkResponse, LinkedIdentitiesResponse } from "@saas/contracts/auth";
import { createSqlExecutor } from "@saas/db/d1";
import { createIdentityRepository } from "@saas/db/identity";
import { createAuthService, isPlaceholderEmail, publicUser } from "../services/auth.js";
import { errorResponse, extractBearerToken, successResponse, validationError } from "../http.js";
import { generateAuthIdentityId, generateSecurityEventId, parseUserPublicId, userPublicId } from "../ids.js";
import { getConfiguredProvider } from "../oauth/providers.js";
import { verifyGoogleIdToken, type JwksFetcher } from "../oauth/google-id-token.js";

export interface GoogleLinkDeps {
  repo?: IdentityRepository;
  getKeys?: JwksFetcher;
  now?: () => Date;
}

async function withUser(
  request: Request,
  env: Env,
  requestId: string,
  deps: GoogleLinkDeps,
  run: (repo: IdentityRepository, user: User, now: () => Date) => Promise<Response>,
): Promise<Response> {
  const token = extractBearerToken(request);
  if (!token) return errorResponse("unauthenticated", "Sign in first.", 401, requestId);
  if (!deps.repo && !env.PLATFORM_DB) return errorResponse("internal_error", "Unavailable", 503, requestId);
  const executor = deps.repo ? null : createSqlExecutor(env.PLATFORM_DB!);
  try {
    const repo = deps.repo ?? createIdentityRepository(executor!);
    const now = deps.now ?? (() => new Date());
    const session = await createAuthService({ repo, now }).getSession(token);
    if ("error" in session) return errorResponse("unauthenticated", session.message, 401, requestId);
    const uuid = parseUserPublicId(session.user.id);
    const user = uuid ? await repo.getUserById(uuid) : null;
    if (!user?.ok) return errorResponse("unauthenticated", "Sign in first.", 401, requestId);
    return await run(repo, user.value, now);
  } catch {
    return errorResponse("internal_error", "An unexpected error occurred", 500, requestId);
  } finally {
    if (executor) await executor.dispose();
  }
}

async function linked(repo: IdentityRepository, userId: string): Promise<LinkedIdentitiesResponse> {
  const ids = await repo.listAuthIdentitiesByUser(userId);
  const providers = ids.ok ? [...new Set(ids.value.map((i) => i.provider))] : [];
  return { providers };
}

export function handleLinkedIdentities(request: Request, env: Env, requestId: string, deps: GoogleLinkDeps = {}) {
  return withUser(request, env, requestId, deps, async (repo, user) => successResponse(await linked(repo, user.id), requestId));
}

export async function handleGoogleLink(request: Request, env: Env, requestId: string, deps: GoogleLinkDeps = {}): Promise<Response> {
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

  return withUser(request, env, requestId, deps, async (repo, user, now) => {
    let identity;
    try {
      identity = await verifyGoogleIdToken(credential, cfg.clientId, now().getTime(), deps.getKeys);
    } catch {
      return errorResponse("server_error", "Couldn't reach Google. Please try again.", 502, requestId);
    }
    if (!identity) return errorResponse("invalid_grant", "Google didn't verify. Please try again.", 401, requestId);

    const existing = await repo.getAuthIdentityByProviderSubject("google", identity.subject);
    if (existing.ok && existing.value.userId !== user.id) {
      return errorResponse("google_taken", "This Google account already signs in to another SplitEco account.", 409, requestId);
    }
    if (!existing.ok) {
      // One Google account per SplitEco account (OL-13). Linking the same one again is fine.
      const mine = await repo.listAuthIdentitiesByUser(user.id);
      if (!mine.ok) return errorResponse("internal_error", "Couldn't link Google. Please try again.", 500, requestId);
      if (mine.value.some((i) => i.provider === "google")) {
        return errorResponse("google_linked", "Your account is already linked to a Google account. It can't be linked to another.", 409, requestId);
      }
      const created = await repo.createAuthIdentity({
        id: generateAuthIdentityId(),
        userId: user.id,
        provider: "google",
        subject: identity.subject,
        metadata: { emailVerified: identity.emailVerified, linkedFromAccount: true },
        createdAt: now(),
      });
      if (!created.ok) {
        return created.error.kind === "conflict"
          ? errorResponse("google_taken", "This Google account already signs in to another SplitEco account.", 409, requestId)
          : errorResponse("internal_error", "Couldn't link Google. Please try again.", 500, requestId);
      }
      await repo.recordSecurityEvent({
        id: generateSecurityEventId(),
        eventType: "auth_identity.linked",
        outcome: "success",
        userId: user.id,
        occurredAt: now(),
        metadata: { provider: "google", method: "account" },
      });
    }

    // Google proved this email: an account without one takes it, if it's free.
    let current = user;
    let emailAdded = false;
    if (isPlaceholderEmail(user.email) && identity.email && identity.emailVerified) {
      const taken = await repo.getUserByEmail(identity.email.toLowerCase());
      if (!taken.ok) {
        const set = await repo.setUserEmail(user.id, identity.email, now());
        if (set.ok) {
          current = set.value;
          emailAdded = true;
        }
      }
    }

    const out: GoogleLinkResponse = {
      ...(await linked(repo, user.id)),
      emailAdded,
      user: publicUser({
        id: userPublicId(current.id),
        email: current.email,
        displayName: current.displayName,
        lastOrgSlug: current.lastOrgSlug,
        avatarUrl: current.avatarUrl,
      }),
    };
    return successResponse(out, requestId);
  });
}

export function handleGoogleUnlink(request: Request, env: Env, requestId: string, deps: GoogleLinkDeps = {}) {
  return withUser(request, env, requestId, deps, async (repo, user, now) => {
    const removed = await repo.deleteAuthIdentities(user.id, "google");
    if (!removed.ok) return errorResponse("internal_error", "Couldn't unlink Google. Please try again.", 500, requestId);
    if (removed.value > 0) {
      await repo.recordSecurityEvent({
        id: generateSecurityEventId(),
        eventType: "auth_identity.unlinked",
        outcome: "success",
        userId: user.id,
        occurredAt: now(),
        metadata: { provider: "google" },
      });
    }
    return successResponse(await linked(repo, user.id), requestId);
  });
}
