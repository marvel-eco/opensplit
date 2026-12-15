import type { RealtimeHub } from "./realtime/hub.js";
export interface Env {
  PLATFORM_DB?: D1Database;
  MEMBERSHIP_WORKER?: Fetcher;
  POLICY_WORKER?: Fetcher;
  BILLING_WORKER?: Fetcher;
  ENVIRONMENT: string;
  /** One live channel per person (realtime-sync). */
  REALTIME_HUB?: DurableObjectNamespace<RealtimeHub>;
  /** Runtime secret (splits scan); unset → 503 ai_unavailable. */
  ANTHROPIC_API_KEY?: string;
  /** Comma-separated emails that may see product analytics. */
  ADMIN_EMAILS?: string;
  /** Runtime secret: the VAPID key pair as a P-256 JWK. Unset → no push, inbox only. */
  VAPID_PRIVATE_KEY?: string;
  /** VAPID contact, e.g. mailto:support@spliteco.app. */
  PUSH_SUBJECT?: string;
  /** Runtime secret (MB-5): the Firebase service-account JSON for FCM. Unset → no phone-app push. */
  FCM_SERVICE_ACCOUNT?: string;
  /** MB-11: the Evolution API (WhatsApp) gateway that sends phone codes. Any unset → numbers can't be verified. */
  EVOLUTION_API_URL?: string;
  EVOLUTION_API_KEY?: string;
  EVOLUTION_INSTANCE?: string;
  /** MB-14: Firebase SMS verification, preferred over WhatsApp when set. Project id falls back to FCM_SERVICE_ACCOUNT's. */
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_WEB_API_KEY?: string;
  FIREBASE_WEB_APP_ID?: string;
  /** "off" turns Firebase SMS off even with the keys set. */
  FIREBASE_SMS?: string;
  /** Receipt photos (RS epic), bills/{owner}/{billId}. Unbound → photos stay in D1. */
  RECEIPTS?: R2Bucket;
}
