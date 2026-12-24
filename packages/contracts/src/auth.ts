// Auth contract types for the identity-worker API surface.

export interface LoginStartRequest {
  email: string;
}

export interface LoginCompleteRequest {
  challengeId: string;
  code: string;
}

export interface AuthUser {
  id: string;
  /** null for an account with no email (signed up by phone, phone-sign-in). */
  email: string | null;
  /** False for an account with no email. Absent from older servers. */
  hasEmail?: boolean;
  displayName: string | null;
  /**
   * Slug of the org the user last worked in — a cross-device default-landing
   * hint. Optional: only the profile/session read populates it.
   */
  lastOrgSlug?: string | null;
  /**
   * Profile picture: an https URL or a small image data URL; null when none.
   * Optional: only the profile/session read populates it.
   */
  avatarUrl?: string | null;
}

export interface LoginStartResponse {
  challengeId: string;
  expiresAt: string;
  /** Seconds before another code can be sent (absent from older servers). */
  resendInSeconds?: number;
  delivery: {
    mode: "local_debug" | "email";
    emailHint: string;
    code?: string;
  };
}

export interface LoginCompleteResponse {
  token: string;
  tokenType: "bearer";
  expiresAt: string;
  user: AuthUser;
}

export interface SessionResponse {
  session: {
    id: string;
    expiresAt: string;
    createdAt: string;
  };
  user: AuthUser;
}

export interface LogoutResponse {
  success: true;
}

// Actor context returned by bearer resolution.
// Backward-compatible: user-session flows return actorType "user";
// API-key flows return actorType "service_principal".
export interface ActorContext {
  actorType: "user" | "service_principal";
  actorId: string;
  orgId?: string;
  projectId?: string | null;
  displayName?: string | null;
  email?: string | null;
}

// Extended session response with optional actor context.
// When `actor` is absent, the caller should infer actorType "user"
// from the existing `user` field for backward compatibility.
export interface BearerResolutionResponse {
  actor: ActorContext;
  session?: {
    id: string;
    expiresAt: string;
    createdAt: string;
  };
  user?: AuthUser;
}

// OAuth sign-in contracts.
//
// The `start` and `callback` routes are browser-redirect flows (not JSON
// endpoints), so they have no request/response body contract. The only JSON
// surface is the provider list, which lets the console render a sign-in button
// only for providers that are fully configured server-side.

export interface OAuthProviderInfo {
  /** Stable provider id used in the route path, e.g. "github". */
  id: string;
  /** Human-readable label for the sign-in button, e.g. "GitHub". */
  displayName: string;
  /**
   * Public OAuth client id, present for Google so the console can show
   * Google's in-page sign-in (bottom sheet / popup). Not a secret.
   */
  clientId?: string;
}

export interface OAuthProvidersResponse {
  providers: OAuthProviderInfo[];
}

// Profile route contracts (self-scoped, user-session only)

export interface ProfileResponse {
  user: AuthUser;
}

export interface UpdateProfileRequest {
  /** Omit to leave unchanged (partial update). */
  displayName?: string | null;
  /** Omit to leave unchanged (partial update). */
  lastOrgSlug?: string | null;
  /**
   * Omit to leave unchanged; null removes the picture. An https:// URL
   * (<= 2048 chars) or a data:image/(jpeg|png|webp);base64 URL (<= 300 KB).
   */
  avatarUrl?: string | null;
}

export interface ApiSuccessEnvelope<T> {
  data: T;
  meta: {
    requestId: string;
    cursor: string | null;
  };
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
    requestId: string;
  };
}

// ── Sign in or sign up with a phone number (epic phone-sign-in) ─────────────

/** GET /v1/auth/phone/methods: the ways a phone can be proved right now. */
export interface PhoneMethodsResponse {
  /** Firebase web config for SMS codes, or null when SMS is off. */
  sms: { projectId: string; apiKey: string; authDomain: string; appId?: string } | null;
  /** WhatsApp codes (PS-3). */
  whatsapp: boolean;
}

/** POST /v1/auth/phone/sms */
export interface PhoneSmsSignInRequest {
  /** The Firebase ID token for the proved number. */
  idToken: string;
  /** Only when signing up: the new account's name. */
  name?: string;
}

/**
 * The answer to a phone sign-in: a session, or `needs_name` when the number has
 * no account yet (send the same proof again with a name to sign up).
 */
export type PhoneSignInResponse =
  | { status: "needs_name" }
  | {
      status: "signed_in" | "created";
      token: string;
      expiresAt: string;
      user: { id: string; displayName: string | null };
    };

// ── Add your email, proved by a code (phone-sign-in PS-6) ───────────────────
// An account gets one email. Both steps answer 409 `email_linked` when it has one.

/** POST /v1/auth/email/start */
export interface EmailVerifyStartRequest {
  email: string;
}

export interface EmailVerifyStartResponse {
  /** Signed; send it back with the code. */
  ticket: string;
  expiresAt: string;
  resendInSeconds: number;
  delivery: { mode: "local_debug" | "email"; emailHint: string; code?: string };
}

/** POST /v1/auth/email/complete */
export interface EmailVerifyCompleteRequest {
  ticket: string;
  code: string;
}

export interface EmailVerifyCompleteResponse {
  user: AuthUser;
}

// ── Link Google to your account (phone-sign-in PS-7) ───────────────────────

/** GET /v1/auth/identities: the sign-in providers linked to you, like ["google"]. */
export interface LinkedIdentitiesResponse {
  providers: string[];
}

/** POST /v1/auth/oauth/google/link. 409 `google_linked` when another Google account is linked, `google_taken` when this one is someone else's. */
export interface GoogleLinkRequest {
  /** A Google ID token from Google's sign-in button. */
  credential: string;
}

export interface GoogleLinkResponse extends LinkedIdentitiesResponse {
  /** True when your account had no email and took Google's verified one. */
  emailAdded: boolean;
  user: AuthUser;
}
