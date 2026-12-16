import type { Env } from "./env";
import { consoleWorkersDevOrigin } from "./app-config";

// Deploy hostnames for `apps/web-console-next` (Next.js + opennextjs/cloudflare)
// under the cloudflare-workers-assets-turbo composition. Per-env naming via
// `${prefix}-${env}` so the cutover keeps a stable shape across environments.
// Identity values (subdomain, worker prefix) come from `./app-config`.
//
// Legacy `apps/web-console` (vanilla Vite, Pages) was decommissioned in Task 0083
// (custom-domain swing to web-console-next Workers). No CORS allowlist entry is
// needed for the now-orphaned Pages hostnames — they are not served by any
// current frontend.
const WORKERS_ORIGINS: Record<string, string> = {
  dev: consoleWorkersDevOrigin("dev"),
  stage: consoleWorkersDevOrigin("stage"),
  prod: consoleWorkersDevOrigin("prod"),
  // The shared PR preview (intent.yaml `preview`): workers.dev only.
  preview: consoleWorkersDevOrigin("preview"),
};

// Deployed environments accept only their own console, never another's.
const LOCKED_ENVIRONMENTS = new Set(["stage", "prod", "preview"]);

const LOCALHOST_RE = /^https?:\/\/localhost(:\d+)?$/;
const VITE_DEV_RE = /^https?:\/\/127\.0\.0\.1(:\d+)?$/;

const ALLOWED_HEADERS = [
  "authorization",
  "content-type",
  "x-request-id",
  "traceparent",
  "idempotency-key",
  "x-d1-bookmark",
].join(", ");

const EXPOSED_HEADERS = [
  "x-request-id",
  // Phase timings, so the console (and anyone debugging) can see where a slow request went.
  "server-timing",
  // Whether Smart Placement moved the worker next to its database.
  "cf-placement",
  "x-d1-bookmark",
].join(", ");

const ALLOWED_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
const MAX_AGE = "86400";

export function isAllowedOrigin(origin: string | null, env: Env): boolean {
  if (!origin) return false;

  if (LOCALHOST_RE.test(origin)) return true;
  if (VITE_DEV_RE.test(origin)) return true;

  const environment = env.ENVIRONMENT;
  // CONSOLE_CUSTOM_DOMAIN may list several hosts, comma-separated (e.g. the
  // old and the new brand's domain while both are served).
  const customDomains = (env.CONSOLE_CUSTOM_DOMAIN ?? "")
    .split(",")
    .map((d) => d.trim())
    .filter(Boolean);
  const isCustom = customDomains.some((d) => origin === `https://${d}`);

  if (environment && LOCKED_ENVIRONMENTS.has(environment)) {
    if (isCustom) return true;
    if (origin === WORKERS_ORIGINS[environment]) return true;
    return false;
  }

  if (isCustom) return true;
  for (const workerOrigin of Object.values(WORKERS_ORIGINS)) {
    if (origin === workerOrigin) return true;
  }

  return false;
}

export function handlePreflight(request: Request, env: Env): Response | null {
  if (request.method !== "OPTIONS") return null;

  const origin = request.headers.get("origin");
  if (!isAllowedOrigin(origin, env)) {
    return new Response(null, { status: 204 });
  }

  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": origin!,
      "access-control-allow-methods": ALLOWED_METHODS,
      "access-control-allow-headers": ALLOWED_HEADERS,
      "access-control-expose-headers": EXPOSED_HEADERS,
      "access-control-max-age": MAX_AGE,
      "access-control-allow-credentials": "true",
      vary: "Origin",
    },
  });
}

/** Baseline security headers on every API response: JSON is never sniffed, framed or cached. */
function withSecurityHeaders(headers: Headers): Headers {
  headers.set("x-content-type-options", "nosniff");
  headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  headers.set("referrer-policy", "no-referrer");
  if (!headers.has("cache-control")) headers.set("cache-control", "no-store");
  return headers;
}

export function applyCorsHeaders(response: Response, request: Request, env: Env): Response {
  const origin = request.headers.get("origin");
  if (!isAllowedOrigin(origin, env)) {
    try {
      withSecurityHeaders(response.headers);
      return response;
    } catch {
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers: withSecurityHeaders(new Headers(response.headers)) });
    }
  }

  const headers = withSecurityHeaders(new Headers(response.headers));
  headers.set("access-control-allow-origin", origin!);
  headers.set("access-control-allow-credentials", "true");
  headers.set("access-control-expose-headers", EXPOSED_HEADERS);
  headers.set("vary", "Origin");

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
