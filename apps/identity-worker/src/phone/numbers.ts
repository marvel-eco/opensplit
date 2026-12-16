/**
 * Who owns a verified phone number (epic phone-sign-in, design §1).
 *
 * Signing in by phone reads and writes `split_phone_numbers`, the table
 * Account → Phone number (MB-11, projects worker) keeps. Both workers share the
 * D1 database, so a number verified either way is one record: it finds friends
 * and it signs you in. `user_id` there is the public user id (`usr_…`), the
 * actor id the edge passes to the projects worker.
 */

export interface PhoneOwners {
  /** The public user id that owns this verified number, or null. */
  ownerOf(e164: string): Promise<string | null>;
  /** Make the number this user's, verified and findable, moving it from anyone else. */
  claim(publicUserId: string, e164: string): Promise<void>;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function d1PhoneOwners(db: D1Database): PhoneOwners {
  return {
    async ownerOf(e164) {
      const row = await db
        .prepare(`SELECT user_id FROM split_phone_numbers WHERE e164 = ?`)
        .bind(e164)
        .first<{ user_id: string }>();
      return row?.user_id ?? null;
    },
    async claim(publicUserId, e164) {
      const now = new Date().toISOString();
      // The same hash the projects worker keeps for contact matching (MB-12).
      const hash = await sha256Hex(e164);
      await db.batch([
        db.prepare(`DELETE FROM split_phone_numbers WHERE e164 = ? AND user_id != ?`).bind(e164, publicUserId),
        db
          .prepare(
            `INSERT INTO split_phone_numbers (user_id, e164, phone_hash, findable, verified_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)
             ON CONFLICT (user_id) DO UPDATE SET e164 = excluded.e164, phone_hash = excluded.phone_hash,
               verified_at = excluded.verified_at, updated_at = excluded.updated_at`,
          )
          .bind(publicUserId, e164, hash, now, now),
      ]);
    },
  };
}

/** In-memory owners for tests. */
export function memoryPhoneOwners(seed: Record<string, string> = {}): PhoneOwners & { byNumber: Map<string, string> } {
  const byNumber = new Map(Object.entries(seed));
  return {
    byNumber,
    async ownerOf(e164) {
      return byNumber.get(e164) ?? null;
    },
    async claim(publicUserId, e164) {
      for (const [n, u] of byNumber) if (u === publicUserId) byNumber.delete(n);
      byNumber.set(e164, publicUserId);
    },
  };
}
