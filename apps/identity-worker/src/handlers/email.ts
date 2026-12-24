/**
 * Add your email, once, proved by a code (epic phone-sign-in, PS-6).
 *
 * POST /v1/auth/email/start    {email}         → a signed ticket; the code goes by email
 * POST /v1/auth/email/complete {ticket, code}  → the email is yours; the profile comes back
 */
import type { Env } from "../env.js";
import type { IdentityRepository, User } from "@saas/db/identity";
import type { EmailVerifyCompleteResponse, EmailVerifyStartResponse } from "@saas/contracts/auth";
import { createSqlExecutor } from "@saas/db/d1";
import { createIdentityRepository } from "@saas/db/identity";
import { buildIdempotencyKey, enqueueNotification } from "@saas/notifications-client";
import { createAuthService, publicUser } from "../services/auth.js";
import { createEmailVerification } from "../services/email-verify.js";
import { errorResponse, extractBearerToken, successResponse, validationError } from "../http.js";
import { parseUserPublicId, userPublicId } from "../ids.js";

const SYSTEM_ORG_ID = "00000000-0000-0000-0000-000000000000";

export interface EmailDeps {
  repo?: IdentityRepository;
  now?: () => Date;
  enqueueNotification?: typeof enqueueNotification;
}

function hint(email: string): string {
  const at = email.indexOf("@");
  return at < 1 ? "***" : `${email[0]}***@${email.slice(at + 1)}`;
}

/** The signed-in person, or a ready error response. */
async function signedIn(
  request: Request,
  env: Env,
  requestId: string,
  deps: EmailDeps,
  run: (repo: IdentityRepository, user: User, now: () => Date, secret: string) => Promise<Response>,
): Promise<Response> {
  const token = extractBearerToken(request);
  if (!token) return errorResponse("unauthenticated", "Sign in first.", 401, requestId);
  const secret = env.OAUTH_STATE_SECRET;
  if (!secret) return errorResponse("unsupported", "Adding an email isn't switched on.", 400, requestId);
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
    return await run(repo, user.value, now, secret);
  } catch {
    return errorResponse("internal_error", "An unexpected error occurred", 500, requestId);
  } finally {
    if (executor) await executor.dispose();
  }
}

export async function handleEmailStart(request: Request, env: Env, requestId: string, deps: EmailDeps = {}): Promise<Response> {
  let body: { email?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return validationError(requestId, { body: ["JSON body required"] });
  }
  if (typeof body?.email !== "string") return validationError(requestId, { email: ["An email is required"] });
  const email = body.email;

  return signedIn(request, env, requestId, deps, async (repo, user, now, secret) => {
    const r = await createEmailVerification({ repo, now, secret }).start(user, email);
    if ("error" in r) {
      if (r.error === "rate_limited") {
        const res = errorResponse("rate_limited", r.message, 429, requestId, { retryAfterSeconds: r.retryAfterSeconds });
        res.headers.set("retry-after", String(r.retryAfterSeconds));
        return res;
      }
      const status = r.error === "email_taken" || r.error === "email_linked" ? 409 : r.error === "internal_error" ? 500 : 400;
      return errorResponse(r.error, r.message, status, requestId);
    }
    const debug = env.DEBUG_DELIVERY === "true";
    if (!debug) {
      const ticketId = r.ticket.slice(0, 64);
      await (deps.enqueueNotification ?? enqueueNotification)(
        env,
        { internalActor: "identity-worker", actorSubjectType: "system", actorSubjectId: "identity-worker", requestId },
        {
          orgId: SYSTEM_ORG_ID,
          category: "security",
          templateKey: "auth.verify_email",
          templateData: { code: r.rawCode, expiresAt: r.expiresAt.toISOString(), requestId },
          recipient: { channel: "email", address: email.trim().toLowerCase() },
          idempotencyKey: buildIdempotencyKey("auth.verify_email", ticketId),
          correlationId: requestId,
        },
      );
    }
    const out: EmailVerifyStartResponse = {
      ticket: r.ticket,
      expiresAt: r.expiresAt.toISOString(),
      resendInSeconds: r.resendInSeconds,
      delivery: { mode: debug ? "local_debug" : "email", emailHint: hint(email.trim()), ...(debug ? { code: r.rawCode } : {}) },
    };
    return successResponse(out, requestId);
  });
}

export async function handleEmailComplete(request: Request, env: Env, requestId: string, deps: EmailDeps = {}): Promise<Response> {
  let body: { ticket?: unknown; code?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return validationError(requestId, { body: ["JSON body required"] });
  }
  if (typeof body?.ticket !== "string" || body.ticket.length > 4096) return validationError(requestId, { ticket: ["A ticket is required"] });
  if (typeof body.code !== "string" || !/^\d{6}$/.test(body.code.trim())) {
    return validationError(requestId, { code: ["A valid 6-digit code is required"] });
  }
  const { ticket, code } = body as { ticket: string; code: string };

  return signedIn(request, env, requestId, deps, async (repo, user, now, secret) => {
    const r = await createEmailVerification({ repo, now, secret }).complete(user, ticket, code);
    if ("error" in r) {
      const status: Record<string, number> = {
        invalid_ticket: 400,
        invalid_code: 400,
        code_expired: 422,
        code_used: 422,
        too_many_attempts: 429,
        email_taken: 409,
        email_linked: 409,
        internal_error: 500,
      };
      const details = r.attemptsLeft !== undefined ? { attemptsLeft: r.attemptsLeft } : undefined;
      return errorResponse(r.error, r.message, status[r.error] ?? 500, requestId, details);
    }
    const u = r.user;
    const out: EmailVerifyCompleteResponse = {
      user: publicUser({
        id: userPublicId(u.id),
        email: u.email,
        displayName: u.displayName,
        lastOrgSlug: u.lastOrgSlug,
        avatarUrl: u.avatarUrl,
      }),
    };
    return successResponse(out, requestId);
  });
}
