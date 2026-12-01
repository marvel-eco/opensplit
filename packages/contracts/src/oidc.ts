// HB-2 (spliteco-hub design §1–§3): SplitEco as an OpenID Connect provider for
// partner apps (authorization code + PKCE S256).
//
// Public (identity-worker, through api-edge; standard OAuth/OIDC shapes, no envelope):
//   GET  /.well-known/openid-configuration
//   GET  /oauth/authorize    → 302 to the console's consent page (or an error to redirect_uri)
//   POST /oauth/token        authorization_code | refresh_token (form-encoded)
//   GET  /oauth/userinfo     Bearer <sps_dlg_ access token>
//   GET  /oauth/jwks
//
// The consent handoff (for the console, HB-3; a signed-in session only, enveloped):
//   1. /oauth/authorize checks the client, the exact redirect_uri and the PKCE
//      challenge, then redirects the browser to
//        {console}/oauth/consent?request=<opaque>
//      A bad client or redirect_uri never redirects; it answers 400 itself.
//   2. The console signs the person in if needed (keeping ?request), then
//        GET  /v1/auth/oauth/consent?request=<opaque>  → OidcConsentRequestView
//      and shows the client's name, icon and scopes.
//   3. On Allow / Deny:
//        POST /v1/auth/oauth/consent { request, decision } → OidcConsentDecisionResponse
//      and the console navigates to `redirectTo` (the partner's redirect_uri
//      with `code` and `state`, or `error=access_denied` and `state`).
//   The opaque request is signed and lasts OIDC_CONSENT_REQUEST_TTL_SECONDS.

export const OIDC_CONSENT_REQUEST_TTL_SECONDS = 10 * 60;
/** Identity scopes; every client may ask for these. `openid` is required. */
export const OIDC_IDENTITY_SCOPES = ["openid", "profile", "email"] as const;
export const OIDC_CONSENT_PATH = "/oauth/consent";

export type OidcConsentDecision = "approve" | "deny";

export interface OidcConsentRequestView {
  client: { id: string; name: string; iconUrl: string | null };
  /** Every scope being asked for, identity scopes included, e.g. ["openid","email","profile","splits.read"]. */
  scopes: string[];
  /** The origin the person will be sent back to, for display. */
  redirectOrigin: string;
}

export interface OidcConsentDecisionRequest {
  request: string;
  decision: OidcConsentDecision;
}

export interface OidcConsentDecisionResponse {
  redirectTo: string;
}
