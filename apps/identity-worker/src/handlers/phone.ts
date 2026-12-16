/**
 * Sign in or sign up with a phone number (epic phone-sign-in, PS-2).
 *
 * GET  /v1/auth/phone/methods: which proofs are on (Firebase SMS now; WhatsApp in PS-3).
 * POST /v1/auth/phone/sms {idToken, name?}: a Firebase-proved number signs in its
 *      owner, or, with a name, creates the account. No name and no owner → needs_name.
 */
import type { Env } from "../env.js";
import type { IdentityRepository } from "@saas/db/identity";
import type { PhoneMethodsResponse, PhoneSignInResponse } from "@saas/contracts/auth";
import { createSqlExecutor } from "@saas/db/d1";
import { createIdentityRepository } from "@saas/db/identity";
import { createAuthService } from "../services/auth.js";
import { errorResponse, successResponse, validationError } from "../http.js";
import { extractRequestContext } from "../request-context.js";
import { ensurePersonalOrg } from "../solo-mode.js";
import { firebaseSmsConfig, verifiedPhoneFromIdToken, type KeyFetcher } from "../phone/firebase.js";
import { d1PhoneOwners, type PhoneOwners } from "../phone/numbers.js";

export interface PhoneDeps {
  repo?: IdentityRepository;
  phones?: PhoneOwners;
  fetchKeys?: KeyFetcher;
  now?: () => Date;
}

export function handlePhoneMethods(env: Env, requestId: string): Response {
  const body: PhoneMethodsResponse = { sms: firebaseSmsConfig(env), whatsapp: false };
  return successResponse(body, requestId);
}

export async function handlePhoneSms(request: Request, env: Env, requestId: string, deps: PhoneDeps = {}): Promise<Response> {
  const sms = firebaseSmsConfig(env);
  if (!sms) return errorResponse("unsupported", "Phone sign-in by SMS isn't switched on.", 400, requestId);

  let body: { idToken?: unknown; name?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return validationError(requestId, { body: ["JSON body required"] });
  }
  const idToken = body?.idToken;
  if (typeof idToken !== "string" || idToken.length < 20 || idToken.length > 8192) {
    return validationError(requestId, { idToken: ["A Firebase ID token is required"] });
  }
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";

  const now = deps.now?.() ?? new Date();
  let e164: string | null;
  try {
    e164 = await verifiedPhoneFromIdToken(idToken, sms.projectId, { fetchKeys: deps.fetchKeys, now: now.getTime() });
  } catch {
    return errorResponse("server_error", "Couldn't check the code. Please try again.", 502, requestId);
  }
  if (!e164) return errorResponse("invalid_grant", "That phone check didn't verify. Please try again.", 401, requestId);

  if (!deps.repo && !env.PLATFORM_DB) return errorResponse("server_error", "Unavailable", 500, requestId);
  const executor = deps.repo ? null : createSqlExecutor(env.PLATFORM_DB!);
  try {
    const repo = deps.repo ?? createIdentityRepository(executor!);
    const phones = deps.phones ?? d1PhoneOwners(env.PLATFORM_DB!);
    const auth = createAuthService({ repo, now: () => now, ctx: extractRequestContext(request, requestId) });
    const result = await auth.signInWithPhone({ e164, name: name || null, method: "sms" }, phones);
    if ("error" in result) {
      const status = result.error === "account_unavailable" ? 403 : 500;
      return errorResponse(result.error, result.message, status, requestId);
    }
    if (result.status === "needs_name") {
      const out: PhoneSignInResponse = { status: "needs_name" };
      return successResponse(out, requestId);
    }
    await ensurePersonalOrg(env, requestId, result.user);
    const out: PhoneSignInResponse = {
      status: result.status,
      token: result.token,
      expiresAt: result.expiresAt.toISOString(),
      user: { id: result.user.id, displayName: result.user.displayName },
    };
    return successResponse(out, requestId);
  } finally {
    if (executor) await executor.dispose();
  }
}
