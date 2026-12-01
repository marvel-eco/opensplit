import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";

export interface Env {
  /**
   * The OAuth store (infra/terraform/cloudflare-kv `mcp_oauth`): clients,
   * grants, tokens, pending connect requests and expense drafts. The provider library reads
   * it as `OAUTH_KV`; index.ts aliases it.
   */
  MCP_OAUTH_KV: KVNamespace;
  /** api-edge: every tool's call goes here, with the person's delegated token. */
  API_EDGE: Fetcher;
  /** identity-worker: only POST /v1/internal/delegations/refresh. */
  IDENTITY_WORKER?: Fetcher;
  ENVIRONMENT: string;
  /** The console's origin: where /authorize sends people, and the only origin /connect/* answers. */
  /**
   * The console's origin(s), comma-separated. The first is where people are
   * sent to consent and the base for links; every one may call /connect/*.
   */
  CONSOLE_ORIGIN: string;
  /** This worker's own origin: the OAuth issuer, and the MCP resource is `${MCP_PUBLIC_ORIGIN}/mcp`. */
  MCP_PUBLIC_ORIGIN: string;
}

/** What the provider library sees: the KV under its own name, and its helpers. */
export interface ProviderEnv extends Env {
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
}

/** What a grant carries, encrypted (design §2): the delegated token never leaves it but to api-edge. */
export interface GrantProps {
  /** `sps_dlg_…`: the bearer every tool sends to api-edge. */
  delegatedToken: string;
  /** What the person allowed, as identity recorded it. */
  scopes: string[];
  /** `dlg_…` */
  delegationId: string;
  /** ISO 8601: when the delegated token ends (refresh rotates it before then); null when identity did not say. */
  delegatedExpiresAt: string | null;
}

/** What a grant carries in the clear (the library keeps it unencrypted so grants can be listed). */
export interface GrantMetadata {
  delegationId: string;
  clientName: string;
}

/** Every console origin allowed for /connect/*, without trailing slashes. */
export function consoleOrigins(env: Pick<Env, "CONSOLE_ORIGIN">): string[] {
  return env.CONSOLE_ORIGIN.split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean);
}

/** The console origin people are sent to (the first listed). */
export function consoleOrigin(env: Pick<Env, "CONSOLE_ORIGIN">): string {
  return consoleOrigins(env)[0] ?? "";
}
