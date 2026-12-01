import type { Env } from "./env";
import { errorResponse } from "./http";
import { isAllowedOrigin } from "./cors";
import { resolveActor } from "./resolve-actor";

/**
 * GET /v1/realtime — a person's live channel (realtime-sync epic, RT-1).
 *
 * Browsers can't put an Authorization header on a WebSocket, so the app
 * offers two subprotocols: `spliteco` and the session token. The edge reads
 * the token from there, checks the page's origin, resolves the person and
 * forwards the upgrade to projects-worker, which hands it to that person's
 * RealtimeHub. The 101 response goes back untouched (rewrapping it for CORS
 * would drop the socket, and CORS doesn't apply to WebSockets).
 */
export const REALTIME_PATH = "/v1/realtime";
const SUBPROTOCOL = "spliteco";

export async function handleRealtime(request: Request, env: Env, requestId: string): Promise<Response> {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return errorResponse("upgrade_required", "Connect with a WebSocket", 426, requestId);
  }
  const origin = request.headers.get("origin");
  if (origin && !isAllowedOrigin(origin, env)) {
    return errorResponse("forbidden", "Origin not allowed", 403, requestId);
  }
  const protocols = (request.headers.get("sec-websocket-protocol") ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  const token = protocols.find((p) => p !== SUBPROTOCOL);
  if (!protocols.includes(SUBPROTOCOL) || !token) {
    return errorResponse("unauthenticated", "Missing session", 401, requestId);
  }
  if (!env.PROJECTS_WORKER) return errorResponse("internal_error", "Realtime unavailable", 503, requestId);

  const authed = new Request(request.url, { headers: { authorization: `Bearer ${token}` } });
  const actor = await resolveActor(authed, env, requestId);
  if ("error" in actor) return actor.error;
  if (actor.delegation || actor.subjectType !== "user") {
    return errorResponse("forbidden", "Live updates are for signed-in people", 403, requestId);
  }

  const headers = new Headers();
  headers.set("upgrade", "websocket");
  headers.set("connection", "Upgrade");
  for (const name of ["sec-websocket-key", "sec-websocket-version", "sec-websocket-extensions"]) {
    const v = request.headers.get(name);
    if (v) headers.set(name, v);
  }
  headers.set("sec-websocket-protocol", SUBPROTOCOL);
  headers.set("x-request-id", requestId);
  headers.set("x-actor-subject-id", actor.subjectId);
  headers.set("x-actor-subject-type", actor.subjectType);
  return env.PROJECTS_WORKER.fetch(new Request(`https://projects.internal${REALTIME_PATH}`, { headers }));
}
