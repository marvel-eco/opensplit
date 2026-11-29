// Where to go after sign in, when a page sent a signed-out visitor to /login
// (`/login?next=/connect?req=…`). Kept in sessionStorage too, so the Google
// round trip (which lands on /auth/callback) still comes back.

import { appConfig } from "./app-config";

const key = (): string => `${appConfig().storagePrefix}.returnTo`;

/** A same-origin path, or null (never `//host`, `/\host` or a full URL). */
export function safeReturnPath(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return null;
  return raw;
}

/** `/login?next=<path>` for this path. */
export function loginUrlReturningTo(path: string): string {
  return `/login?next=${encodeURIComponent(path)}`;
}

/** Remember `next` from the login page's address (call on the login page). */
export function rememberReturnPath(raw: string | null | undefined): void {
  const path = safeReturnPath(raw);
  try {
    if (path) window.sessionStorage.setItem(key(), path);
    else window.sessionStorage.removeItem(key());
  } catch {
    /* storage blocked: the email flow still has it in the address */
  }
}

/** The remembered path, cleared as it is read. */
export function takeReturnPath(): string | null {
  try {
    const path = safeReturnPath(window.sessionStorage.getItem(key()));
    window.sessionStorage.removeItem(key());
    return path;
  } catch {
    return null;
  }
}
