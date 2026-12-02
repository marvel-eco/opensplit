// HB-2 (spliteco-hub design §3): partner apps that may "Sign in with SplitEco".
//
// The list is one JSON secret on identity-worker, OAUTH_PARTNER_CLIENTS — no
// table, no registration UI; only sister apps we run are clients:
//
//   [{
//     "clientId": "cookpool",
//     "secretHash": "<hex sha-256 of the client secret>",   // omit for a public (PKCE-only) client
//     "name": "Cookpool",
//     "iconUrl": "https://cookpool.app/icon.png",
//     "redirectUris": ["https://cookpool.app/auth/spliteco/callback"],  // exact match
//     "allowedScopes": ["splits.read", "splits.write"]
//   }]
//
// An entry that does not parse is dropped (and the rest still work), so one
// typo never signs every partner out.

import { hashSha256 } from "../crypto.js";

export interface PartnerClient {
  clientId: string;
  /** Hex SHA-256 of the client secret; null for a public client (PKCE only). */
  secretHash: string | null;
  name: string;
  iconUrl: string | null;
  redirectUris: string[];
  /** Delegation scopes this client may ask for (openid, profile and email are always allowed). */
  allowedScopes: string[];
}

const CLIENT_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;

function strings(v: unknown): string[] | null {
  return Array.isArray(v) && v.every((s) => typeof s === "string") ? (v as string[]) : null;
}

function parseClient(raw: unknown): PartnerClient | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.clientId !== "string" || !CLIENT_ID_RE.test(r.clientId)) return null;
  if (typeof r.name !== "string" || r.name.trim().length === 0) return null;
  const secretHash = r.secretHash === undefined || r.secretHash === null ? null : r.secretHash;
  if (secretHash !== null && (typeof secretHash !== "string" || !HEX64_RE.test(secretHash.toLowerCase()))) return null;
  const redirectUris = strings(r.redirectUris);
  if (!redirectUris || redirectUris.length === 0) return null;
  const allowedScopes = strings(r.allowedScopes ?? []);
  if (!allowedScopes) return null;
  const iconUrl = typeof r.iconUrl === "string" && r.iconUrl.startsWith("https://") ? r.iconUrl : null;
  return {
    clientId: r.clientId,
    secretHash: secretHash === null ? null : (secretHash as string).toLowerCase(),
    name: r.name.trim().slice(0, 80),
    iconUrl,
    redirectUris,
    allowedScopes,
  };
}

/** Every well-formed client in the secret; [] when it is unset or not JSON. */
export function parsePartnerClients(json: string | undefined): PartnerClient[] {
  if (!json) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: PartnerClient[] = [];
  for (const raw of parsed) {
    const c = parseClient(raw);
    if (c && !out.some((o) => o.clientId === c.clientId)) out.push(c);
  }
  return out;
}

export function findPartnerClient(json: string | undefined, clientId: string | null | undefined): PartnerClient | null {
  if (!clientId) return null;
  return parsePartnerClients(json).find((c) => c.clientId === clientId) ?? null;
}

/** Merge secret OAUTH_PARTNER_CLIENTS with non-secret OAUTH_PARTNER_CLIENTS_EXTRA (secret takes precedence). */
export function allPartnerClients(env: {
  OAUTH_PARTNER_CLIENTS?: string;
  OAUTH_PARTNER_CLIENTS_EXTRA?: string;
}): PartnerClient[] {
  const out = parsePartnerClients(env.OAUTH_PARTNER_CLIENTS);
  for (const extra of parsePartnerClients(env.OAUTH_PARTNER_CLIENTS_EXTRA)) {
    if (!out.some((o) => o.clientId === extra.clientId)) out.push(extra);
  }
  return out;
}

export function findPartnerClientInEnv(
  env: { OAUTH_PARTNER_CLIENTS?: string; OAUTH_PARTNER_CLIENTS_EXTRA?: string },
  clientId: string | null | undefined,
): PartnerClient | null {
  if (!clientId) return null;
  return allPartnerClients(env).find((c) => c.clientId === clientId) ?? null;
}

/** Exact string match only: no prefix, no wildcard, no trailing-slash leniency. */
export function isRegisteredRedirect(client: PartnerClient, redirectUri: string | null | undefined): redirectUri is string {
  return typeof redirectUri === "string" && client.redirectUris.includes(redirectUri);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let m = 0;
  for (let i = 0; i < a.length; i++) m |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return m === 0;
}

/** A confidential client must present its secret; a public one must present none. */
export async function authenticateClient(client: PartnerClient, secret: string | null): Promise<boolean> {
  if (client.secretHash === null) return secret === null || secret === "";
  if (!secret) return false;
  return timingSafeEqual(await hashSha256(secret), client.secretHash);
}
