// HB-2: Sign in with SplitEco — the OIDC provider's public routes, forwarded
// to identity-worker as they are (standard OAuth shapes, no envelope):
//
//   GET  /.well-known/openid-configuration
//   GET  /oauth/authorize      (302s are handed to the browser, not followed)
//   POST /oauth/token          (form-encoded; client auth in Authorization: Basic or the body)
//   GET  /oauth/userinfo       (Bearer sps_dlg_…; identity-worker checks it, see index.ts)
//   GET  /oauth/jwks
//
// Rate-limited like the auth routes; never idempotency-cached (a token
// response must not be stored or replayed). The consent routes the console
// calls are ordinary auth routes (auth-facade.ts, /v1/auth/oauth/consent).

import type { Env } from "./env";
import { errorResponse } from "./http";
import { enforceRateLimit, mergeRateLimitHeaders } from "./rate-limit.js";

const OIDC_ROUTES: Record<string, ReadonlySet<string>> = {
  "/.well-known/openid-configuration": new Set(["GET"]),
  "/oauth/authorize": new Set(["GET"]),
  "/oauth/token": new Set(["POST"]),
  "/oauth/userinfo": new Set(["GET", "POST"]),
  "/oauth/jwks": new Set(["GET"]),
};

const FORWARDED_HEADERS = ["authorization", "content-type", "accept"];

export function isOidcRoute(pathname: string): boolean {
  return pathname in OIDC_ROUTES;
}

export async function handleOidcRoute(request: Request, env: Env, requestId: string, pathname: string): Promise<Response> {
  const methods = OIDC_ROUTES[pathname];
  if (!methods) return errorResponse("not_found", `Route not found: ${pathname}`, 404, requestId);
  if (!methods.has(request.method)) return errorResponse("unsupported", "Method not allowed", 405, requestId);

  const rate = await enforceRateLimit(request, requestId, env, "auth");
  if (rate.kind === "denied") return rate.response;
  if (!env.IDENTITY_WORKER) {
    return mergeRateLimitHeaders(errorResponse("internal_error", "Authentication service unavailable", 503, requestId), rate.headers);
  }

  const headers = new Headers({ "x-request-id": requestId });
  for (const name of FORWARDED_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const url = new URL(request.url);
  const init: RequestInit = { method: request.method, headers, redirect: "manual" };
  if (request.method === "POST") init.body = request.body;

  try {
    const downstream = await env.IDENTITY_WORKER.fetch(new URL(pathname + url.search, "https://identity.internal").toString(), init);
    return mergeRateLimitHeaders(new Response(downstream.body, { status: downstream.status, headers: downstream.headers }), rate.headers);
  } catch {
    return mergeRateLimitHeaders(errorResponse("internal_error", "Authentication service unavailable", 503, requestId), rate.headers);
  }
}
