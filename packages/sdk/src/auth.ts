import type {
  LoginCompleteRequest,
  LoginCompleteResponse,
  LoginStartRequest,
  LoginStartResponse,
  LogoutResponse,
  EmailVerifyCompleteRequest,
  GoogleLinkRequest,
  GoogleLinkResponse,
  LinkedIdentitiesResponse,
  EmailVerifyCompleteResponse,
  EmailVerifyStartRequest,
  EmailVerifyStartResponse,
  OAuthProvidersResponse,
  PhoneMethodsResponse,
  PhoneSignInResponse,
  PhoneSmsSignInRequest,
  ProfileResponse,
  SessionResponse,
  UpdateProfileRequest,
} from "@saas/contracts/auth";
import type {
  CreateDelegationRequest,
  CreateDelegationResponse,
  DelegationsListResponse,
  RevokeDelegationResponse,
  UpdateDelegationRequest,
  UpdateDelegationResponse,
} from "@saas/contracts/delegations";

import type { RequestOptions, Transport } from "./transport.js";

/**
 * Auth resource client (Task 0103).
 *
 * Wraps the identity-worker public auth surface exposed by the api-edge
 * `auth-facade` route table:
 *   - POST   /v1/auth/login/start
 *   - POST   /v1/auth/login/complete
 *   - GET    /v1/auth/session
 *   - POST   /v1/auth/logout
 *   - GET    /v1/auth/profile
 *   - PATCH  /v1/auth/profile
 *
 * Stripe parity: `loginStart`, `loginComplete`, and `logout` are POSTs that
 * accept a caller-owned `idempotencyKey` via `RequestOptions`. The SDK MUST
 * NOT auto-generate one — it is forwarded verbatim if present, omitted
 * otherwise.
 *
 * Note: `/v1/auth/resolve` is intentionally NOT exposed — that endpoint is
 * internal to service-binding bearer resolution. `/v1/auth/security-events`
 * is also out of scope here; it lives on `SecurityEventsClient` (Task 0099).
 */
export class AuthClient {
  constructor(private readonly transport: Transport) {}

  /** POST /v1/auth/login/start */
  loginStart(
    input: LoginStartRequest,
    opts: RequestOptions = {},
  ): Promise<LoginStartResponse> {
    return this.transport.request<LoginStartResponse>(
      {
        method: "POST",
        path: "/v1/auth/login/start",
        body: input,
      },
      opts,
    );
  }

  /** POST /v1/auth/login/complete */
  loginComplete(
    input: LoginCompleteRequest,
    opts: RequestOptions = {},
  ): Promise<LoginCompleteResponse> {
    return this.transport.request<LoginCompleteResponse>(
      {
        method: "POST",
        path: "/v1/auth/login/complete",
        body: input,
      },
      opts,
    );
  }

  /** GET /v1/auth/oauth/providers — the configured OAuth sign-in providers. */
  listOAuthProviders(opts: RequestOptions = {}): Promise<OAuthProvidersResponse> {
    return this.transport.request<OAuthProvidersResponse>(
      {
        method: "GET",
        path: "/v1/auth/oauth/providers",
      },
      opts,
    );
  }

  /**
   * Build the absolute URL that begins an OAuth login. This is NOT an XHR
   * endpoint — assign it to `window.location` so the provider redirect and the
   * state-cookie handshake run as top-level browser navigations.
   *
   * @param providerId provider id from {@link listOAuthProviders} (e.g. "github")
   * @param returnTo   absolute URL the user is returned to after sign-in
   *                   (must be an allow-listed console origin server-side)
   */
  oauthStartUrl(providerId: string, returnTo: string): string {
    const url = new URL(
      `${this.transport.baseUrl}/v1/auth/oauth/${encodeURIComponent(providerId)}/start`,
    );
    url.searchParams.set("return_to", returnTo);
    return url.toString();
  }

  /**
   * POST /v1/auth/oauth/google/id-token — trade the ID token from Google's
   * in-page sign-in (bottom sheet / popup) for a session.
   */
  googleIdTokenSignIn(
    credential: string,
    opts: RequestOptions = {},
  ): Promise<{ token: string; token_type: "bearer"; expires_at: string }> {
    return this.transport.request(
      { method: "POST", path: "/v1/auth/oauth/google/id-token", body: { credential } },
      opts,
    );
  }

  /** GET /v1/auth/phone/methods: the ways a phone number can be proved (phone-sign-in). */
  phoneMethods(opts: RequestOptions = {}): Promise<PhoneMethodsResponse> {
    return this.transport.request<PhoneMethodsResponse>({ method: "GET", path: "/v1/auth/phone/methods" }, opts);
  }

  /**
   * POST /v1/auth/phone/sms: sign in with a Firebase-proved phone number, or
   * sign up by sending the same token again with a name after `needs_name`.
   */
  phoneSmsSignIn(input: PhoneSmsSignInRequest, opts: RequestOptions = {}): Promise<PhoneSignInResponse> {
    return this.transport.request<PhoneSignInResponse>(
      { method: "POST", path: "/v1/auth/phone/sms", body: input },
      opts,
    );
  }

  /** GET /v1/auth/identities: the sign-in providers linked to you. */
  linkedIdentities(opts: RequestOptions = {}): Promise<LinkedIdentitiesResponse> {
    return this.transport.request<LinkedIdentitiesResponse>({ method: "GET", path: "/v1/auth/identities" }, opts);
  }

  /** POST /v1/auth/oauth/google/link: link the Google account in this ID token. */
  linkGoogle(input: GoogleLinkRequest, opts: RequestOptions = {}): Promise<GoogleLinkResponse> {
    return this.transport.request<GoogleLinkResponse>({ method: "POST", path: "/v1/auth/oauth/google/link", body: input }, opts);
  }

  /** DELETE /v1/auth/oauth/google/link: unlink Google. */
  unlinkGoogle(opts: RequestOptions = {}): Promise<LinkedIdentitiesResponse> {
    return this.transport.request<LinkedIdentitiesResponse>({ method: "DELETE", path: "/v1/auth/oauth/google/link" }, opts);
  }

  /** POST /v1/auth/email/start: email a code to the address you want on your account. */
  startEmailVerification(input: EmailVerifyStartRequest, opts: RequestOptions = {}): Promise<EmailVerifyStartResponse> {
    return this.transport.request<EmailVerifyStartResponse>({ method: "POST", path: "/v1/auth/email/start", body: input }, opts);
  }

  /** POST /v1/auth/email/complete: the code is right, so the email becomes yours. */
  completeEmailVerification(input: EmailVerifyCompleteRequest, opts: RequestOptions = {}): Promise<EmailVerifyCompleteResponse> {
    return this.transport.request<EmailVerifyCompleteResponse>({ method: "POST", path: "/v1/auth/email/complete", body: input }, opts);
  }

  /** GET /v1/auth/session */
  getSession(opts: RequestOptions = {}): Promise<SessionResponse> {
    return this.transport.request<SessionResponse>(
      {
        method: "GET",
        path: "/v1/auth/session",
      },
      opts,
    );
  }

  /** POST /v1/auth/logout */
  logout(opts: RequestOptions = {}): Promise<LogoutResponse> {
    return this.transport.request<LogoutResponse>(
      {
        method: "POST",
        path: "/v1/auth/logout",
      },
      opts,
    );
  }

  /** GET /v1/auth/profile */
  getProfile(opts: RequestOptions = {}): Promise<ProfileResponse> {
    return this.transport.request<ProfileResponse>(
      {
        method: "GET",
        path: "/v1/auth/profile",
      },
      opts,
    );
  }

  /** PATCH /v1/auth/profile */
  /** Close your account for good (send after the app has cleared its own data). */
  deleteAccount(opts: RequestOptions = {}): Promise<{ deleted: boolean }> {
    return this.transport.request<{ deleted: boolean }>(
      { method: "DELETE", path: "/v1/auth/profile", body: { confirm: "DELETE" } },
      opts,
    );
  }

  updateProfile(
    input: UpdateProfileRequest,
    opts: RequestOptions = {},
  ): Promise<ProfileResponse> {
    return this.transport.request<ProfileResponse>(
      {
        method: "PATCH",
        path: "/v1/auth/profile",
        body: input,
      },
      opts,
    );
  }

  // ── Delegated tokens for assistants  ──────────────
  // A signed-in session only: the console's consent page mints one for an
  // MCP client, and Connected assistants lists and disconnects them. A
  // delegated token calling these is refused (`ForbiddenError`, reason
  // "session_required" at identity, "scope" at the edge).

  /** GET /v1/auth/delegations — your live delegations, newest first. */
  delegations(opts: RequestOptions = {}): Promise<DelegationsListResponse> {
    return this.transport.request<DelegationsListResponse>(
      { method: "GET", path: "/v1/auth/delegations" },
      opts,
    );
  }

  /** POST /v1/auth/delegations — mint one; the token in the answer is shown this once. */
  createDelegation(
    input: CreateDelegationRequest,
    opts: RequestOptions = {},
  ): Promise<CreateDelegationResponse> {
    return this.transport.request<CreateDelegationResponse>(
      { method: "POST", path: "/v1/auth/delegations", body: input },
      opts,
    );
  }

  /**
   * PATCH /v1/auth/delegations/:id — change what an assistant may do (Look
   * only / Add & edit), within what was allowed when
   * it was connected; in force at the edge within its 30 s actor cache.
   */
  updateDelegation(id: string, input: UpdateDelegationRequest, opts: RequestOptions = {}): Promise<UpdateDelegationResponse> {
    return this.transport.request<UpdateDelegationResponse>(
      { method: "PATCH", path: `/v1/auth/delegations/${encodeURIComponent(id)}`, body: input },
      opts,
    );
  }

  /** DELETE /v1/auth/delegations/:id — disconnect: the token stops working within the edge's 30 s actor cache. */
  revokeDelegation(id: string, opts: RequestOptions = {}): Promise<RevokeDelegationResponse> {
    return this.transport.request<RevokeDelegationResponse>(
      { method: "DELETE", path: `/v1/auth/delegations/${encodeURIComponent(id)}` },
      opts,
    );
  }
}
