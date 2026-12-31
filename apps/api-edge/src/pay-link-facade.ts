import type { Env } from "./env.js";
import { errorResponse } from "./http.js";
import { enforceRateLimit, mergeRateLimitHeaders } from "./rate-limit.js";

/**
 * A payment request's link (PQ-1): `/v1/pay/{code}`, opened by someone who has
 * no SplitEco account. The code in the path is the only key, so nothing else
 * the browser sends is passed on: no authorization, no cookies, no email.
 * projects-worker checks the code and decides what it may show.
 */
const PAY_LINK_RE = /^\/v1\/pay\/[A-Za-z0-9]{1,64}(?:\/(?:opened|paid|received|not-received))?$/;

export function isPayLinkRoute(pathname: string): boolean {
  return PAY_LINK_RE.test(pathname);
}

export async function handlePayLinkRoute(request: Request, env: Env, requestId: string, pathname: string): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST") {
    return errorResponse("unsupported", "Method not allowed", 405, requestId);
  }
  // Counted by address only: a made-up bearer token must not buy a fresh allowance.
  const ip = request.headers.get("CF-Connecting-IP");
  const counted = new Request(request.url, { method: request.method, headers: ip ? { "CF-Connecting-IP": ip } : {} });
  const limit = await enforceRateLimit(counted, requestId, env, "pay");
  if (limit.kind === "denied") return limit.response;
  if (!env.PROJECTS_WORKER) return errorResponse("internal_error", "Projects service unavailable", 503, requestId);

  const init: RequestInit = { method: request.method, headers: { "x-request-id": requestId, "content-type": "application/json" } };
  if (request.method === "POST") init.body = request.body;
  try {
    const res = await env.PROJECTS_WORKER.fetch(`https://projects.internal${pathname}`, init);
    return mergeRateLimitHeaders(res, limit.headers);
  } catch {
    return errorResponse("internal_error", "Projects service unavailable", 503, requestId);
  }
}
