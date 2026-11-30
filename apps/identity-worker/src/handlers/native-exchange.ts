import type { Env } from "../env.js";
import type { SqlExecutor } from "@saas/db/d1";
import { createSqlExecutor } from "@saas/db/d1";
import { errorResponse, successResponse, validationError } from "../http.js";
import { exchangeNativeCode, isValidVerifier } from "../oauth/native.js";

/**
 * POST /v1/auth/native/exchange {code, verifier} → {token, token_type, expires_at}
 *
 * The phone app's half of a native sign-in (MB-3, oauth/native.ts): the code
 * came back on `spliteco://auth`, the verifier never left the app. Every
 * failure is the same 400 so a caller cannot tell a used code from a wrong
 * verifier.
 */
export async function handleNativeExchange(
  request: Request,
  env: Env,
  requestId: string,
  deps?: { db?: SqlExecutor; now?: () => Date },
): Promise<Response> {
  let body: { code?: unknown; verifier?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return validationError(requestId, { body: ["JSON body required"] });
  }
  const code = typeof body?.code === "string" && body.code.length <= 64 ? body.code : null;
  if (!code || !isValidVerifier(body?.verifier)) {
    return validationError(requestId, { code: ["code and verifier are required"] });
  }

  if (!deps?.db && !env.PLATFORM_DB) return errorResponse("server_error", "Unavailable", 500, requestId);
  const executor = deps?.db ? null : createSqlExecutor(env.PLATFORM_DB!);
  try {
    const result = await exchangeNativeCode(deps?.db ?? executor!, code, body.verifier, deps?.now?.() ?? new Date());
    if (!result.ok) return errorResponse("invalid_grant", "This sign-in link has expired. Try again.", 400, requestId);
    return successResponse(
      { token: result.session.token, token_type: "bearer", expires_at: result.session.expiresAt },
      requestId,
    );
  } finally {
    if (executor) await executor.dispose();
  }
}
