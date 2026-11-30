/**
 * An invite code opened from a link (`/join?code=…`), kept across sign-in and
 * onboarding until the app opens the Join page with it.
 */
const KEY = "spliteco.pendingJoin";

export function joinUrl(code: string, origin = typeof window === "undefined" ? "" : window.location.origin): string {
  return `${origin}/join?code=${encodeURIComponent(code)}`;
}

/** `ab12cd34ef56` → `AB12-CD34-EF56`, easier to read out or type. */
export function prettyCode(code: string): string {
  return code.toUpperCase().replace(/(.{4})(?=.)/g, "$1-");
}

/** A pasted link or a typed code, as the code. */
export function parseInvite(input: string): string {
  const raw = input.trim();
  try {
    const url = new URL(raw);
    const c = url.searchParams.get("code") ?? url.searchParams.get("join");
    if (c) return c.trim().toLowerCase().replace(/[\s-]+/g, "");
  } catch {
    /* not a link */
  }
  return raw.toLowerCase().replace(/[\s-]+/g, "");
}

export function rememberPendingJoin(code: string): void {
  try {
    window.localStorage.setItem(KEY, code);
  } catch {
    /* storage blocked */
  }
}

export function takePendingJoin(): string | null {
  try {
    const c = window.localStorage.getItem(KEY);
    window.localStorage.removeItem(KEY);
    return c;
  } catch {
    return null;
  }
}
