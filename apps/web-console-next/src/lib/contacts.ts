/**
 * "Who in my contacts is on SplitEco?" (epic mobile-apps, MB-12).
 *
 * The phone app reads the contacts (lib/native.ts), this turns every number
 * into E.164 and then SHA-256 on the phone, and only the hashes go to the
 * server, which answers with the people who verified one of those numbers and
 * let friends find them. Everyone else stays on the phone, offered as a new
 * person by name.
 */
import type { OpenSplit } from "@saas/sdk";
import { normalizePhone } from "@saas/contracts/splits";
import { readPhoneContacts, type PhoneContact } from "./native";

export interface ContactOnSplitEco {
  userId: string;
  /** Their SplitEco name, else your name for them. */
  displayName: string;
  /** Your name for them in your contacts. */
  contactName: string;
  avatarUrl: string | null;
  avatarColor: string;
}

export interface OtherContact {
  name: string;
  e164: string;
}

export interface ContactsResult {
  onSplitEco: ContactOnSplitEco[];
  others: OtherContact[];
  /** iOS "limited access": only the contacts the person picked. */
  limited: boolean;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Each contact's first usable number, normalised; contacts with none are dropped. Exported for tests. */
export function contactNumbers(contacts: PhoneContact[]): Array<{ name: string; numbers: string[] }> {
  return contacts
    .map((c) => ({
      name: c.name.trim(),
      numbers: [...new Set(c.phones.map((p) => normalizePhone(p)).filter((n): n is string => !!n))],
    }))
    .filter((c) => c.name && c.numbers.length > 0);
}

const MAX_HASHES = 3000;
const ALLOWED_KEY = "spliteco.contactsAllowed";

/** Whether contacts were read successfully before (so opening the picker may read them again quietly). */
function allowedBefore(): boolean {
  try {
    return window.localStorage.getItem(ALLOWED_KEY) === "1";
  } catch {
    return false;
  }
}

function remember(allowed: boolean): void {
  try {
    if (allowed) window.localStorage.setItem(ALLOWED_KEY, "1");
    else window.localStorage.removeItem(ALLOWED_KEY);
  } catch {
    /* ignore */
  }
}
let cached: { key: string; at: number; result: ContactsResult } | null = null;

/**
 * Read, hash and match the phone's contacts. null when contacts can't be read
 * here (a browser, an older app build, or access refused). Cached for ten
 * minutes per org; `fresh` skips the cache.
 */
export async function findContactsOnSplitEco(
  client: OpenSplit,
  orgId: string,
  fresh = false,
  /** Only when contacts were allowed before: never shows the permission prompt. */
  quiet = false,
): Promise<ContactsResult | null> {
  if (!fresh && cached && cached.key === orgId && Date.now() - cached.at < 10 * 60_000) return cached.result;
  if (quiet && !allowedBefore()) return null;
  const read = await readPhoneContacts();
  if (!read) {
    remember(false);
    return null;
  }
  remember(true);
  const people = contactNumbers(read.contacts);
  const byHash = new Map<string, { name: string; e164: string }>();
  for (const p of people) {
    for (const n of p.numbers) {
      if (byHash.size >= MAX_HASHES) break;
      byHash.set(await sha256Hex(n), { name: p.name, e164: n });
    }
  }
  const { matches } = byHash.size ? await client.splits.matchContacts(orgId, { hashes: [...byHash.keys()] }) : { matches: [] };
  const found = new Map<string, ContactOnSplitEco>();
  const matchedNames = new Set<string>();
  for (const m of matches) {
    const c = byHash.get(m.hash);
    if (!c || found.has(m.userId)) continue;
    matchedNames.add(c.name);
    found.set(m.userId, {
      userId: m.userId,
      displayName: m.displayName?.trim() || c.name,
      contactName: c.name,
      avatarUrl: m.avatarUrl,
      avatarColor: m.avatarColor,
    });
  }
  const others = people
    .filter((p) => !matchedNames.has(p.name))
    .map((p) => ({ name: p.name, e164: p.numbers[0]! }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const result: ContactsResult = {
    onSplitEco: [...found.values()].sort((a, b) => a.displayName.localeCompare(b.displayName)),
    others,
    limited: read.limited,
  };
  cached = { key: orgId, at: Date.now(), result };
  return result;
}

/** Forget the cached match (tests, or after the person changes contacts access). */
export function forgetContactsCache(): void {
  cached = null;
}
