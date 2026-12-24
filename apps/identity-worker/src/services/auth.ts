import type { DelegationsRepository, IdentityRepository, IdentityResult, User } from "@saas/db/identity";
import type { DelegationActor } from "@saas/contracts/delegations";
import { resolveDelegatedToken } from "./delegations.js";
import { hashSha256 } from "../crypto.js";
import type { PhoneOwners } from "../phone/numbers.js";
import {
  generateUserId,
  generateSessionId,
  generateChallengeId,
  generateAuthIdentityId,
  generateSecurityEventId,
  generateCode,
  generateTokenSecret,
  buildSessionToken,
  parseSessionToken,
  userPublicId,
  sessionPublicId,
  challengePublicId,
  parseChallengePublicId,
  parseUserPublicId,
} from "../ids.js";

export interface RequestContext {
  requestId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

export interface AuthServiceDeps {
  repo: IdentityRepository;
  now: () => Date;
  ctx?: RequestContext;
  /**
   * Delegated tokens (ported from Cookpool MC-2). Without it a `sps_dlg_`
   * token resolves as nothing — only /v1/auth/resolve needs to pass it.
   */
  delegations?: DelegationsRepository;
  /**
   * Whether an email code may still create an account. On until the phone
   * sign-up screens ship (phone-sign-in PS-4), which set EMAIL_SIGNUP=off.
   */
  allowEmailSignup?: boolean;
}

export interface StartLoginResult {
  challengeId: string;
  expiresAt: Date;
  emailHint: string;
  rawCode: string;
  /** Seconds before another code can be sent to this address. */
  resendInSeconds: number;
}

export interface StartLoginError {
  error: "internal_error" | "rate_limited" | "no_account";
  message: string;
  /** With rate_limited: seconds until a code can be sent again. */
  retryAfterSeconds?: number;
}

export interface CompleteLoginResult {
  token: string;
  expiresAt: Date;
  user: { id: string; email: string; displayName: string | null };
}

export interface CompleteLoginError {
  error:
    | "not_found"
    | "precondition_failed"
    | "internal_error"
    | "invalid_code"
    | "too_many_attempts"
    | "code_expired"
    | "code_used";
  message: string;
  /** With invalid_code: wrong codes still allowed before this code stops working. */
  attemptsLeft?: number;
}

export interface LoginWithOAuthInput {
  /** Provider id (e.g. "github"). */
  provider: string;
  /** Stable, provider-scoped subject id. */
  subject: string;
  /** Email reported by the provider, if any. */
  email: string | null;
  /** Whether the provider asserts the email is verified (gates account linking). */
  emailVerified: boolean;
  /** Display name reported by the provider, if any. */
  displayName: string | null;
  /** Profile picture URL reported by the provider, if any. Saved only when the user has none. */
  avatarUrl?: string | null;
}

export interface LoginWithOAuthResult {
  token: string;
  expiresAt: Date;
  user: { id: string; email: string; displayName: string | null };
}

export interface LoginWithOAuthError {
  error: "email_required" | "email_unverified" | "internal_error";
  message: string;
}

export interface GetSessionResult {
  session: { id: string; expiresAt: Date; createdAt: Date };
  user: { id: string; email: string; displayName: string | null; lastOrgSlug: string | null; avatarUrl: string | null };
}

export interface GetSessionError {
  error: "unauthenticated";
  message: string;
}

export interface LogoutError {
  error: "unauthenticated" | "internal_error";
  message: string;
}

export interface ResolveBearerResult {
  actorType: "user" | "service_principal";
  actorId: string;
  orgId?: string;
  projectId?: string | null;
  displayName?: string | null;
  email?: string | null;
  session?: { id: string; expiresAt: Date; createdAt: Date };
  user?: { id: string; email: string; displayName: string | null };
  /** A delegated token's: the user acts through an assistant, within these scopes. No session. */
  delegation?: DelegationActor;
}

export interface ResolveBearerError {
  error: "unauthenticated";
  message: string;
}

export interface UpdateProfileResult {
  user: { id: string; email: string; displayName: string | null; lastOrgSlug: string | null; avatarUrl: string | null };
}

export interface UpdateProfileError {
  error: "unauthenticated" | "forbidden" | "validation_failed" | "internal_error";
  message: string;
  details?: Record<string, unknown>;
}

const CHALLENGE_TTL_MS = 10 * 60 * 1000;
/** Email sign-in codes: a wait between sends, a cap per hour, and wrong tries per code. */
export const LOGIN_RESEND_AFTER_S = 30;
export const LOGIN_MAX_CODES_PER_HOUR = 5;
export const LOGIN_CODE_MAX_ATTEMPTS = 5;
const HOUR_MS = 60 * 60 * 1000;

/**
 * Phone accounts have no email (phone-sign-in design §4). `identity_users.email`
 * is NOT NULL and unique, so they get an undeliverable placeholder (RFC 2606
 * `.invalid`) that is never shown or mailed.
 */
export const PHONE_EMAIL_DOMAIN = "phone.spliteco.invalid";
export function isPlaceholderEmail(email: string | null | undefined): boolean {
  return !!email && email.toLowerCase().endsWith(`@${PHONE_EMAIL_DOMAIN}`);
}

/** The account as the page sees it: a placeholder email reads as no email. */
export function publicUser<U extends { email: string }>(user: U): Omit<U, "email"> & { email: string | null; hasEmail: boolean } {
  const hasEmail = !isPlaceholderEmail(user.email);
  return { ...user, email: hasEmail ? user.email : null, hasEmail };
}

export interface PhoneSignInInput {
  /** A number already proved (Firebase SMS or a WhatsApp code), in E.164. */
  e164: string;
  /** Needed only to create an account. */
  name?: string | null;
  method: "sms" | "whatsapp";
}

export type PhoneSignInResult =
  | { status: "needs_name" }
  | {
      status: "signed_in" | "created";
      token: string;
      expiresAt: Date;
      user: { id: string; email: string; displayName: string | null };
    };

export interface PhoneSignInError {
  error: "internal_error" | "account_unavailable";
  message: string;
}
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function emailHint(email: string): string {
  const at = email.indexOf("@");
  if (at < 1) return "***@***";
  return `${email[0]}***@${email.slice(at + 1)}`;
}

export function createAuthService(deps: AuthServiceDeps) {
  const { repo, now, ctx, delegations } = deps;
  const allowEmailSignup = deps.allowEmailSignup ?? true;

  function eventBase() {
    return {
      id: generateSecurityEventId(),
      requestId: ctx?.requestId ?? null,
      ip: ctx?.ip ?? null,
      userAgent: ctx?.userAgent ?? null,
      occurredAt: now(),
    };
  }

  async function getSession(token: string): Promise<GetSessionResult | GetSessionError> {
    const parsed = parseSessionToken(token);
    if (!parsed) {
      return { error: "unauthenticated", message: "Invalid token format" };
    }

    const tokenHash = await hashSha256(parsed.secret);
    // PERF12d: one JOIN (session + user) instead of two serial queries.
    const sessionResult = await repo.getSessionWithUserByTokenHash(tokenHash);

    if (!sessionResult.ok) {
      return { error: "unauthenticated", message: "Session not found" };
    }

    const { session, user } = sessionResult.value;
    if (session.revokedAt !== null) {
      return { error: "unauthenticated", message: "Session has been revoked" };
    }
    if (session.expiresAt.getTime() <= now().getTime()) {
      return { error: "unauthenticated", message: "Session has expired" };
    }

    return {
      session: { id: sessionPublicId(session.id), expiresAt: session.expiresAt, createdAt: session.createdAt },
      user: {
        id: userPublicId(user.id),
        email: user.email,
        displayName: user.displayName,
        lastOrgSlug: user.lastOrgSlug,
        avatarUrl: user.avatarUrl,
      },
    };
  }

  async function resolveOrCreateUser(email: string, emailLower: string): Promise<IdentityResult<User>> {
    const existing = await repo.getUserByEmail(emailLower);
    if (existing.ok) return existing;

    const userId = generateUserId();
    const createResult = await repo.createUser({
      id: userId,
      email,
      emailLower,
      createdAt: now(),
    });

    if (!createResult.ok && createResult.error.kind === "conflict") {
      return repo.getUserByEmail(emailLower);
    }

    if (createResult.ok) {
      await repo.createAuthIdentity({
        id: generateAuthIdentityId(),
        userId,
        provider: "email",
        subject: emailLower,
        createdAt: now(),
      });
    }

    return createResult;
  }

  /** A new session for `userId`; the token is shown to the caller once. */
  async function openSession(userId: string, metadata: Record<string, unknown>) {
    const sessionUuid = generateSessionId();
    const secret = generateTokenSecret();
    const tokenHash = await hashSha256(secret);
    const currentTime = now();
    const expiresAt = new Date(currentTime.getTime() + SESSION_TTL_MS);
    const created = await repo.createSession({ id: sessionUuid, userId, tokenHash, expiresAt, createdAt: currentTime });
    if (!created.ok) return null;
    await repo.recordSecurityEvent({
      ...eventBase(),
      eventType: "session.created",
      outcome: "success",
      userId,
      sessionId: sessionUuid,
      metadata,
    });
    return { token: buildSessionToken(sessionUuid, secret), expiresAt };
  }

  return {
    async startLogin(email: string): Promise<StartLoginResult | StartLoginError> {
      const emailLower = email.trim().toLowerCase();
      // Sign-up is by phone now (phone-sign-in): an email code only signs in an account that exists.
      const userResult = isPlaceholderEmail(emailLower)
        ? ({ ok: false } as const)
        : allowEmailSignup
          ? await resolveOrCreateUser(email.trim(), emailLower)
          : await repo.getUserByEmail(emailLower);
      if (!userResult.ok) {
        return { error: "no_account", message: "No SplitEco account uses this email. Sign up with your phone number." };
      }

      const currentTime = now();
      const userId = userResult.value.id;

      // Limits: one code every LOGIN_RESEND_AFTER_S, at most LOGIN_MAX_CODES_PER_HOUR an hour.
      // Read failures don't block sign-in.
      const activity = await repo.loginChallengeActivity(userId, new Date(currentTime.getTime() - HOUR_MS));
      if (activity.ok) {
        const { count, oldest, latest } = activity.value;
        let waitMs = 0;
        if (latest) waitMs = Math.max(waitMs, latest.getTime() + LOGIN_RESEND_AFTER_S * 1000 - currentTime.getTime());
        if (count >= LOGIN_MAX_CODES_PER_HOUR && oldest) {
          waitMs = Math.max(waitMs, oldest.getTime() + HOUR_MS - currentTime.getTime());
        }
        if (waitMs > 0) {
          const retryAfterSeconds = Math.ceil(waitMs / 1000);
          await repo.recordSecurityEvent({
            ...eventBase(),
            eventType: "login.challenge.throttled",
            outcome: count >= LOGIN_MAX_CODES_PER_HOUR ? "hourly_limit" : "resend_wait",
            userId,
            metadata: { method: "email_code", retryAfterSeconds },
          });
          return {
            error: "rate_limited",
            message:
              count >= LOGIN_MAX_CODES_PER_HOUR
                ? "Too many codes sent to this email. Please wait before asking for another."
                : "A code was just sent. Please wait before asking for another.",
            retryAfterSeconds,
          };
        }
      }

      // Only the newest code works.
      await repo.retireLoginChallenges(userId, currentTime);

      const code = generateCode();
      const codeHash = await hashSha256(code);
      const challengeUuid = generateChallengeId();
      const expiresAt = new Date(currentTime.getTime() + CHALLENGE_TTL_MS);

      const challengeResult = await repo.createLoginChallenge({
        id: challengeUuid,
        userId: userResult.value.id,
        method: "email_code",
        codeHash,
        expiresAt,
        createdAt: currentTime,
      });

      if (!challengeResult.ok) {
        return { error: "internal_error", message: "Failed to create login challenge" };
      }

      const eventResult = await repo.recordSecurityEvent({
        ...eventBase(),
        eventType: "login.challenge.created",
        outcome: "success",
        userId: userResult.value.id,
        challengeId: challengeUuid,
        metadata: { method: "email_code" },
      });

      if (!eventResult.ok) {
        return { error: "internal_error", message: "Failed to record security event" };
      }

      return {
        challengeId: challengePublicId(challengeUuid),
        expiresAt,
        emailHint: emailHint(emailLower),
        rawCode: code,
        resendInSeconds: LOGIN_RESEND_AFTER_S,
      };
    },

    async completeLogin(challengeId: string, code: string): Promise<CompleteLoginResult | CompleteLoginError> {
      const challengeUuid = parseChallengePublicId(challengeId);
      if (!challengeUuid) {
        await repo.recordSecurityEvent({
          ...eventBase(),
          eventType: "login.complete.failed",
          outcome: "invalid_challenge_format",
          metadata: { method: "email_code" },
        });
        return { error: "not_found", message: "Challenge not found or code is invalid" };
      }

      const failEvent = (outcome: string) =>
        repo.recordSecurityEvent({
          ...eventBase(),
          eventType: "login.complete.failed",
          outcome,
          challengeId: challengeUuid,
          metadata: { method: "email_code" },
        });
      const tooMany: CompleteLoginError = {
        error: "too_many_attempts",
        message: "Too many wrong codes. Please send a new code.",
      };

      // A code stops working after LOGIN_CODE_MAX_ATTEMPTS wrong tries.
      const challengeRow = await repo.getLoginChallengeById(challengeUuid);
      if (challengeRow.ok) {
        const failed = await repo.countFailedLoginAttempts(challengeUuid, challengeRow.value.createdAt);
        if (!failed.ok) return { error: "internal_error", message: "Failed to complete login" };
        if (failed.value >= LOGIN_CODE_MAX_ATTEMPTS) {
          await failEvent("too_many_attempts");
          return tooMany;
        }
      }

      const codeHash = await hashSha256(code);
      const consumeResult = await repo.consumeLoginChallenge(challengeUuid, codeHash, now());

      if (!consumeResult.ok) {
        const outcomeMap: Record<string, string> = {
          not_found: "invalid_code_or_challenge",
          expired: "expired_challenge",
          already_consumed: "already_consumed",
          wrong_code: "wrong_code",
        };
        await failEvent(outcomeMap[consumeResult.error.kind] ?? "internal_error");

        switch (consumeResult.error.kind) {
          case "not_found":
            return { error: "not_found", message: "This sign-in code isn't valid. Please send a new code." };
          case "expired":
            return { error: "code_expired", message: "This code has expired. Please send a new code." };
          case "already_consumed":
            return {
              error: "code_used",
              message: "This code was already used or replaced by a newer one. Use the newest email, or send a new code.",
            };
          case "wrong_code": {
            const failed = challengeRow.ok
              ? await repo.countFailedLoginAttempts(challengeUuid, challengeRow.value.createdAt)
              : null;
            const attemptsLeft = Math.max(0, LOGIN_CODE_MAX_ATTEMPTS - (failed?.ok ? failed.value : 1));
            if (attemptsLeft === 0) return tooMany;
            return {
              error: "invalid_code",
              message: `That code isn't right. ${attemptsLeft} ${attemptsLeft === 1 ? "try" : "tries"} left.`,
              attemptsLeft,
            };
          }
          default:
            return { error: "internal_error", message: "Failed to complete login" };
        }
      }

      const challenge = consumeResult.value;
      const userResult = await repo.getUserById(challenge.userId);
      if (!userResult.ok) {
        return { error: "internal_error", message: "Failed to resolve user" };
      }

      const sessionUuid = generateSessionId();
      const secret = generateTokenSecret();
      const tokenHash = await hashSha256(secret);
      const currentTime = now();
      const expiresAt = new Date(currentTime.getTime() + SESSION_TTL_MS);

      const sessionResult = await repo.createSession({
        id: sessionUuid,
        userId: challenge.userId,
        tokenHash,
        expiresAt,
        createdAt: currentTime,
      });

      if (!sessionResult.ok) {
        return { error: "internal_error", message: "Failed to create session" };
      }

      const eventResult = await repo.recordSecurityEvent({
        ...eventBase(),
        eventType: "session.created",
        outcome: "success",
        userId: challenge.userId,
        sessionId: sessionUuid,
        challengeId: challengeUuid,
        metadata: { method: "email_code" },
      });

      if (!eventResult.ok) {
        return { error: "internal_error", message: "Failed to record security event" };
      }

      const user = userResult.value;
      return {
        token: buildSessionToken(sessionUuid, secret),
        expiresAt,
        user: { id: userPublicId(user.id), email: user.email, displayName: user.displayName },
      };
    },

    /**
     * Sign in, or sign up, with a phone number already proved (phone-sign-in
     * PS-2/PS-3). The owner of the number in `split_phone_numbers` is signed in;
     * with no owner, a name creates the account (no email) and claims the number.
     */
    async signInWithPhone(
      input: PhoneSignInInput,
      phones: PhoneOwners,
    ): Promise<PhoneSignInResult | PhoneSignInError> {
      const owner = await phones.ownerOf(input.e164);
      if (owner) {
        const uuid = parseUserPublicId(owner);
        const user = uuid ? await repo.getUserById(uuid) : null;
        if (!user?.ok || user.value.status !== "active") {
          return { error: "account_unavailable", message: "This number's account can't be signed in to." };
        }
        const session = await openSession(user.value.id, { method: "phone", via: input.method });
        if (!session) return { error: "internal_error", message: "Failed to create session" };
        return {
          status: "signed_in",
          ...session,
          user: { id: owner, email: user.value.email, displayName: user.value.displayName },
        };
      }

      const name = input.name?.trim();
      if (!name) return { status: "needs_name" };

      const userId = generateUserId();
      const publicId = userPublicId(userId);
      const email = `${publicId}@${PHONE_EMAIL_DOMAIN}`;
      const created = await repo.createUser({ id: userId, email, emailLower: email, displayName: name.slice(0, 80), createdAt: now() });
      if (!created.ok) return { error: "internal_error", message: "Failed to create user" };
      await phones.claim(publicId, input.e164);
      await repo.recordSecurityEvent({
        ...eventBase(),
        eventType: "user.created",
        outcome: "success",
        userId,
        metadata: { method: "phone", via: input.method },
      });
      const session = await openSession(userId, { method: "phone", via: input.method });
      if (!session) return { error: "internal_error", message: "Failed to create session" };
      return { status: "created", ...session, user: { id: publicId, email, displayName: created.value.displayName } };
    },

    async loginWithOAuth(
      input: LoginWithOAuthInput,
    ): Promise<LoginWithOAuthResult | LoginWithOAuthError> {
      const { provider, subject } = input;

      let userId: string;

      // 1. Returning identity: a prior login already linked this provider subject.
      const existing = await repo.getAuthIdentityByProviderSubject(provider, subject);
      if (existing.ok) {
        userId = existing.value.userId;
      } else {
        // First time we've seen this provider subject. We require a VERIFIED
        // email to safely link to (or create) an account. An unverified
        // provider email must never attach to, hijack, or seed an account —
        // and because `email_lower` is unique, we cannot create a parallel
        // account for an email an existing user already owns. So: verified or
        // bust.
        const email = (input.email ?? "").trim();
        const emailLower = email.toLowerCase();
        if (!email) {
          return { error: "email_required", message: "No email available from provider" };
        }
        if (!input.emailVerified) {
          return { error: "email_unverified", message: "Provider email is not verified" };
        }

        // Account-linking policy: link by verified email when an account
        // already exists; otherwise create a fresh one.
        let resolvedUser: User | null = null;
        let createdUser = false;
        const byEmail = await repo.getUserByEmail(emailLower);
        if (byEmail.ok) {
          resolvedUser = byEmail.value;
        } else {
          const newUserId = generateUserId();
          const created = await repo.createUser({
            id: newUserId,
            email,
            emailLower,
            displayName: input.displayName ?? null,
            createdAt: now(),
          });
          if (created.ok) {
            resolvedUser = created.value;
            createdUser = true;
          } else if (created.error.kind === "conflict") {
            // Lost a create race on the email — resolve to the winner.
            const refetch = await repo.getUserByEmail(emailLower);
            if (!refetch.ok) return { error: "internal_error", message: "Failed to resolve user" };
            resolvedUser = refetch.value;
          } else {
            return { error: "internal_error", message: "Failed to create user" };
          }
        }

        userId = resolvedUser.id;

        // One account per provider (OL-13). When this person already has one
        // linked, the verified email still signs them in, but nothing is linked.
        const linkedBefore = createdUser ? null : await repo.listAuthIdentitiesByUser(userId);
        const canLink = !linkedBefore || (linkedBefore.ok && !linkedBefore.value.some((i) => i.provider === provider));
        if (canLink) {
          const link = await repo.createAuthIdentity({
            id: generateAuthIdentityId(),
            userId,
            provider,
            subject,
            metadata: { emailVerified: input.emailVerified },
            createdAt: now(),
          });
          if (!link.ok && link.error.kind === "conflict") {
            // A concurrent callback linked the same subject — defer to the winner.
            const resolved = await repo.getAuthIdentityByProviderSubject(provider, subject);
            if (resolved.ok) userId = resolved.value.userId;
          }

          await repo.recordSecurityEvent({
            ...eventBase(),
            eventType: createdUser ? "user.created" : "auth_identity.linked",
            outcome: "success",
            userId,
            metadata: { provider, method: "oauth", linkedExistingUser: !createdUser },
          });
        }
      }

      // 2. Resolve the user record for the response payload.
      let userResult = await repo.getUserById(userId);
      // Seed the provider's picture only when the person has none; never
      // overwrite one they already have (COALESCE in the repo guards races).
      if (userResult.ok && !userResult.value.avatarUrl && input.avatarUrl) {
        const seeded = await repo.updateUserProfile(userId, {
          avatarUrl: input.avatarUrl,
          avatarOnlyIfUnset: true,
          updatedAt: now(),
        });
        if (seeded.ok) userResult = seeded;
      }
      if (!userResult.ok) {
        return { error: "internal_error", message: "Failed to resolve user" };
      }

      // 3. Issue a session (same opaque-token model as email login).
      const sessionUuid = generateSessionId();
      const secret = generateTokenSecret();
      const tokenHash = await hashSha256(secret);
      const currentTime = now();
      const expiresAt = new Date(currentTime.getTime() + SESSION_TTL_MS);

      const sessionResult = await repo.createSession({
        id: sessionUuid,
        userId,
        tokenHash,
        expiresAt,
        createdAt: currentTime,
      });
      if (!sessionResult.ok) {
        return { error: "internal_error", message: "Failed to create session" };
      }

      const eventResult = await repo.recordSecurityEvent({
        ...eventBase(),
        eventType: "session.created",
        outcome: "success",
        userId,
        sessionId: sessionUuid,
        metadata: { method: "oauth", provider },
      });
      if (!eventResult.ok) {
        return { error: "internal_error", message: "Failed to record security event" };
      }

      const user = userResult.value;
      return {
        token: buildSessionToken(sessionUuid, secret),
        expiresAt,
        user: { id: userPublicId(user.id), email: user.email, displayName: user.displayName },
      };
    },

    async getSession(token: string): Promise<GetSessionResult | GetSessionError> {
      return getSession(token);
    },

    async getProfile(token: string): Promise<GetSessionResult | GetSessionError> {
      // Profile read reuses session resolution — same shape.
      return getSession(token);
    },

    async updateProfile(
      token: string,
      input: { displayName?: string | null; lastOrgSlug?: string | null; avatarUrl?: string | null },
    ): Promise<UpdateProfileResult | UpdateProfileError> {
      // Validate session
      const sessionResult = await getSession(token);
      if ("error" in sessionResult) {
        return { error: "unauthenticated", message: sessionResult.message };
      }

      // Reject API-key/service-principal tokens (they don't parse as session tokens)
      const parsed = parseSessionToken(token);
      if (!parsed) {
        return { error: "forbidden", message: "API keys cannot update user profiles" };
      }

      // Resolve internal user ID from public ID
      const publicId = sessionResult.user.id;
      const uuid = parseUserPublicId(publicId);
      if (!uuid) {
        return { error: "internal_error", message: "Invalid user ID format" };
      }

      // Partial update: forward only the fields the caller provided.
      const patch: {
        displayName?: string | null;
        lastOrgSlug?: string | null;
        avatarUrl?: string | null;
        updatedAt: Date;
      } = {
        updatedAt: now(),
      };
      const changedFields: string[] = [];
      if (input.displayName !== undefined) {
        patch.displayName = input.displayName;
        changedFields.push("displayName");
      }
      if (input.lastOrgSlug !== undefined) {
        patch.lastOrgSlug = input.lastOrgSlug;
        changedFields.push("lastOrgSlug");
      }
      if (input.avatarUrl !== undefined) {
        patch.avatarUrl = input.avatarUrl;
        changedFields.push("avatarUrl");
      }

      const updateResult = await repo.updateUserProfile(uuid, patch);

      if (!updateResult.ok) {
        return { error: "internal_error", message: "Failed to update profile" };
      }

      // Record a security event only for meaningful identity changes. The
      // last-org hint updates on routine navigation, so it must not spam the
      // audit log.
      if (changedFields.includes("displayName") || changedFields.includes("avatarUrl")) {
        await repo.recordSecurityEvent({
          ...eventBase(),
          eventType: "user.profile.updated",
          outcome: "success",
          userId: uuid,
          metadata: { changedFields },
        });
      }

      const user = updateResult.value;
      return {
        user: {
          id: userPublicId(user.id),
          email: user.email,
          displayName: user.displayName,
          lastOrgSlug: user.lastOrgSlug,
          avatarUrl: user.avatarUrl,
        },
      };
    },

    async resolveBearer(token: string): Promise<ResolveBearerResult | ResolveBearerError> {
      // Try session token first (sps_ses_ prefix)
      const parsed = parseSessionToken(token);
      if (parsed) {
        const sessionResult = await getSession(token);
        if ("error" in sessionResult) {
          return { error: "unauthenticated", message: sessionResult.message };
        }
        return {
          actorType: "user",
          actorId: sessionResult.user.id,
          email: sessionResult.user.email,
          displayName: sessionResult.user.displayName,
          session: sessionResult.session,
          user: sessionResult.user,
        };
      }

      // A delegated token (sps_dlg_ prefix): the user plus the delegation's
      // scopes, while it is live. Never falls through to the API-key lookup.
      if (token.startsWith("sps_dlg_")) {
        const resolved = delegations ? await resolveDelegatedToken(delegations, token, now()) : null;
        if (!resolved) return { error: "unauthenticated", message: "Invalid bearer token" };
        const user = {
          id: userPublicId(resolved.user.id),
          email: resolved.user.email,
          displayName: resolved.user.displayName,
        };
        return {
          actorType: "user",
          actorId: user.id,
          email: user.email,
          displayName: user.displayName,
          user,
          delegation: resolved.delegation,
        };
      }

      // Try API key resolution
      const keyHash = await hashSha256(token);
      const apiKeyResult = await repo.getApiKeyByKeyHash(keyHash);
      if (!apiKeyResult.ok) {
        return { error: "unauthenticated", message: "Invalid bearer token" };
      }

      const apiKey = apiKeyResult.value;
      if (apiKey.status !== "active") {
        return { error: "unauthenticated", message: "API key is not active" };
      }
      if (apiKey.revokedAt !== null) {
        return { error: "unauthenticated", message: "API key has been revoked" };
      }
      if (apiKey.expiresAt !== null && apiKey.expiresAt.getTime() <= now().getTime()) {
        return { error: "unauthenticated", message: "API key has expired" };
      }

      // Resolve service principal for display name
      const spResult = await repo.getServicePrincipalById(apiKey.servicePrincipalId);
      const displayName = spResult.ok ? spResult.value.displayName : null;
      const projectId = spResult.ok ? spResult.value.projectId : null;

      return {
        actorType: "service_principal",
        actorId: `sp_${apiKey.servicePrincipalId.replace(/-/g, "")}`,
        orgId: apiKey.orgId,
        projectId,
        displayName,
      };
    },

    async logout(token: string): Promise<{ success: true } | LogoutError> {
      const parsed = parseSessionToken(token);
      if (!parsed) {
        return { error: "unauthenticated", message: "Invalid token format" };
      }

      const tokenHash = await hashSha256(parsed.secret);
      const sessionResult = await repo.getSessionByTokenHash(tokenHash);

      if (!sessionResult.ok) {
        return { error: "unauthenticated", message: "Session not found" };
      }

      const session = sessionResult.value;
      if (session.revokedAt === null) {
        await repo.revokeSession(session.id, now());

        const eventResult = await repo.recordSecurityEvent({
          ...eventBase(),
          eventType: "session.revoked",
          outcome: "success",
          userId: session.userId,
          sessionId: session.id,
          metadata: {},
        });

        if (!eventResult.ok) {
          return { error: "internal_error", message: "Failed to record security event" };
        }
      }

      return { success: true };
    },
  };
}
