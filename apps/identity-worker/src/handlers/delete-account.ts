import type { Env } from "../env.js";
import { errorResponse, extractBearerToken, successResponse, validationError } from "../http.js";
import { createSqlExecutor } from "@saas/db/d1";
import { createIdentityRepository } from "@saas/db/identity";
import { createAuthService } from "../services/auth.js";
import { parseSessionToken } from "../ids.js";

/** `usr_<hex>` → the dashed UUID identity_users stores. */
function toUuid(publicId: string): string | null {
  const m = /^usr_([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/i.exec(publicId);
  return m ? `${m[1]}-${m[2]}-${m[3]}-${m[4]}-${m[5]}`.toLowerCase() : null;
}

/**
 * DELETE /v1/auth/profile with `{ "confirm": "DELETE" }`: close your account.
 * The profile is anonymised (so the email can sign up afresh), every session
 * and assistant connection is revoked, and sign-in links are removed. Rows
 * other people's balances depend on are kept by the splits service.
 */
export async function handleDeleteAccount(request: Request, env: Env, requestId: string): Promise<Response> {
  const token = extractBearerToken(request);
  if (!token) return errorResponse("unauthenticated", "Missing or invalid Authorization header", 401, requestId);
  if (!parseSessionToken(token)) return errorResponse("forbidden", "Only a signed-in person can delete their account", 403, requestId);
  if (!env.PLATFORM_DB) return errorResponse("internal_error", "Database not configured", 503, requestId);

  let body: { confirm?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    /* validated below */
  }
  if (body?.confirm !== "DELETE") return validationError(requestId, { confirm: ['Send { "confirm": "DELETE" } to delete your account'] });

  const executor = createSqlExecutor(env.PLATFORM_DB);
  let userUuid: string | null;
  try {
    const auth = createAuthService({
      repo: createIdentityRepository(executor),
      now: () => new Date(),
      ctx: { requestId, ip: request.headers.get("cf-connecting-ip"), userAgent: request.headers.get("user-agent") },
    });
    const me = await auth.getProfile(token);
    if ("error" in me) return errorResponse(me.error, me.message, 401, requestId);
    userUuid = toUuid(me.user.id) ?? me.user.id;
  } finally {
    await executor.dispose();
  }

  const now = new Date().toISOString();
  const gone = `deleted-${userUuid}@deleted.invalid`;
  const db = env.PLATFORM_DB;
  await db.batch([
    db
      .prepare(
        `UPDATE identity_users SET status = 'deleted', email = ?, email_lower = ?, display_name = NULL, avatar_url = NULL, updated_at = ? WHERE id = ?`,
      )
      .bind(gone, gone, now, userUuid),
    db.prepare(`UPDATE identity_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`).bind(now, userUuid),
    db.prepare(`UPDATE identity_delegations SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`).bind(now, userUuid),
    db.prepare(`DELETE FROM identity_auth_identities WHERE user_id = ?`).bind(userUuid),
  ]);
  return successResponse({ deleted: true }, requestId);
}
