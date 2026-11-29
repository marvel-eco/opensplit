export interface Env {
  PLATFORM_DB?: D1Database;
  MEMBERSHIP_WORKER?: Fetcher;
  POLICY_WORKER?: Fetcher;
  BILLING_WORKER?: Fetcher;
  ENVIRONMENT: string;
  /** Runtime secret (splits scan); unset → 503 ai_unavailable. */
  ANTHROPIC_API_KEY?: string;
}
