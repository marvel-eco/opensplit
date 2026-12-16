/**
 * People in a group who have no account yet: imported from Splitwise, or added
 * by name (epic phone-sign-in, PS-9). For each you can:
 *
 * - link a friend who has an account: they become that person now;
 * - bind a phone number (picked from contacts or typed): whoever verifies that
 *   number, by signing up with it or in Account → Phone number, becomes that
 *   person, with everything they paid and owe.
 *
 * Becoming the person is the existing claim (`claimPlaceholder` in router.ts),
 * passed in so this module doesn't import the router.
 */
import { maskPhone, normalizePhone } from "@saas/contracts/splits";
import type {
  BindSplitPersonPhoneResponse,
  ListSplitUnjoinedPeopleResponse,
  SplitUnjoinedPerson,
} from "@saas/contracts/splits";
import { errorResponse, successResponse } from "../http.js";
import type { ActorContext } from "../router.js";

export type ClaimFn = (
  db: D1Database,
  orgUuid: string,
  groupId: string,
  placeholderId: string,
  actor: ActorContext,
  displayName: string,
  email: string | null,
  viaPersonalInvite: boolean,
) => Promise<{ code: string; message: string; status: number } | null>;

export type NamesFn = (db: D1Database, ids: Iterable<string>) => Promise<Map<string, string>>;

export interface ImportedPeopleDeps {
  claim: ClaimFn;
  names: NamesFn;
}

const isPlaceholder = (id: string) => id.startsWith("frn_");
const isAccount = (id: string) => id.startsWith("usr_");
const asUser = (id: string): ActorContext => ({ subjectId: id, subjectType: "user" }) as ActorContext;

async function json<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

/** The table arrives with migration 390; a worker that deploys first treats it as empty. */
async function safe<T>(run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run();
  } catch {
    return fallback;
  }
}

async function memberOf(db: D1Database, orgUuid: string, groupId: string, userId: string) {
  return db
    .prepare(`SELECT id, display_name, avatar_color FROM split_group_members WHERE org_id = ? AND group_id = ? AND user_id = ?`)
    .bind(orgUuid, groupId, userId)
    .first<{ id: string; display_name: string; avatar_color: string | null }>();
}

/** The checks every action shares: you're in the group, and the person has no account. */
async function guard(db: D1Database, orgUuid: string, groupId: string, personId: string, actor: ActorContext, requestId: string) {
  if (!(await memberOf(db, orgUuid, groupId, actor.subjectId))) {
    return { error: errorResponse("not_found", "Group not found", 404, requestId) };
  }
  if (!isPlaceholder(personId)) {
    return { error: errorResponse("forbidden", "This person already has an account", 403, requestId) };
  }
  const person = await memberOf(db, orgUuid, groupId, personId);
  if (!person) return { error: errorResponse("not_found", "That person isn't in this group", 404, requestId) };
  return { person };
}

/** GET /groups/{id}/people: who in the group has no account yet, and any number waiting for them. */
export async function listUnjoinedPeople(db: D1Database, orgUuid: string, groupId: string, actor: ActorContext, requestId: string) {
  if (!(await memberOf(db, orgUuid, groupId, actor.subjectId))) return errorResponse("not_found", "Group not found", 404, requestId);
  const members = await db
    .prepare(`SELECT user_id, display_name, avatar_color FROM split_group_members WHERE org_id = ? AND group_id = ? ORDER BY joined_at ASC`)
    .bind(orgUuid, groupId)
    .all<{ user_id: string; display_name: string; avatar_color: string | null }>();
  const waiting = await safe(
    async () =>
      (
        await db
          .prepare(`SELECT placeholder_id, e164 FROM split_placeholder_phones WHERE org_id = ?`)
          .bind(orgUuid)
          .all<{ placeholder_id: string; e164: string }>()
      ).results ?? [],
    [] as Array<{ placeholder_id: string; e164: string }>,
  );
  const phoneOf = new Map(waiting.map((w) => [w.placeholder_id, w.e164]));
  const people: SplitUnjoinedPerson[] = (members.results ?? [])
    .filter((m) => isPlaceholder(m.user_id))
    .map((m) => {
      const e164 = phoneOf.get(m.user_id);
      return {
        userId: m.user_id,
        displayName: m.display_name,
        avatarColor: m.avatar_color ?? "#1CC29F",
        phone: e164 ? maskPhone(e164) : null,
      };
    });
  const out: ListSplitUnjoinedPeopleResponse = { people };
  return successResponse(out, requestId);
}

/** POST /groups/{id}/people/{person}/friend {friendUserId}: that friend becomes this person. */
export async function linkPersonToFriend(
  request: Request,
  db: D1Database,
  orgUuid: string,
  groupId: string,
  personId: string,
  actor: ActorContext,
  deps: ImportedPeopleDeps,
  requestId: string,
) {
  const g = await guard(db, orgUuid, groupId, personId, actor, requestId);
  if (g.error) return g.error;
  const body = await json<{ friendUserId?: unknown }>(request);
  const friend = body?.friendUserId;
  if (typeof friend !== "string" || !isAccount(friend) || friend === actor.subjectId) {
    return errorResponse("validation_failed", "Choose a friend who has a SplitEco account", 400, requestId);
  }
  // Only someone you already know on SplitEco: a friend in your list, or someone you share a group with.
  const known =
    (await db.prepare(`SELECT 1 AS ok FROM split_friends WHERE org_id = ? AND user_id = ?`).bind(orgUuid, friend).first()) ??
    (await db
      .prepare(
        `SELECT 1 AS ok FROM split_group_members a JOIN split_group_members b ON a.group_id = b.group_id
         WHERE a.user_id = ? AND b.user_id = ? LIMIT 1`,
      )
      .bind(actor.subjectId, friend)
      .first());
  if (!known) return errorResponse("forbidden", "You can only link a friend you already know on SplitEco", 403, requestId);

  const name = (await deps.names(db, [friend])).get(friend) ?? g.person.display_name;
  const failed = await deps.claim(db, orgUuid, groupId, personId, asUser(friend), name, null, true);
  if (failed) return errorResponse(failed.code, failed.message, failed.status, requestId);
  await safe(() => db.prepare(`DELETE FROM split_placeholder_phones WHERE org_id = ? AND placeholder_id = ?`).bind(orgUuid, personId).run(), null);
  return successResponse({ userId: friend }, requestId);
}

/**
 * PUT /groups/{id}/people/{person}/phone {phone}: whoever verifies this number
 * becomes this person. If someone already has it verified, they join now.
 */
export async function bindPersonPhone(
  request: Request,
  db: D1Database,
  orgUuid: string,
  groupId: string,
  personId: string,
  actor: ActorContext,
  deps: ImportedPeopleDeps,
  requestId: string,
) {
  const g = await guard(db, orgUuid, groupId, personId, actor, requestId);
  if (g.error) return g.error;
  const body = await json<{ phone?: unknown }>(request);
  const e164 = typeof body?.phone === "string" ? normalizePhone(body.phone) : null;
  if (!e164) return errorResponse("validation_failed", "Enter a mobile number, like 98765 43210 or +44 7700 900123.", 400, requestId);

  const owner = await db.prepare(`SELECT user_id FROM split_phone_numbers WHERE e164 = ?`).bind(e164).first<{ user_id: string }>();
  if (owner && owner.user_id === actor.subjectId) {
    return errorResponse("validation_failed", "That's your own number.", 400, requestId);
  }
  if (owner) {
    const name = (await deps.names(db, [owner.user_id])).get(owner.user_id) ?? g.person.display_name;
    const failed = await deps.claim(db, orgUuid, groupId, personId, asUser(owner.user_id), name, null, true);
    if (failed) return errorResponse(failed.code, failed.message, failed.status, requestId);
    await safe(() => db.prepare(`DELETE FROM split_placeholder_phones WHERE org_id = ? AND placeholder_id = ?`).bind(orgUuid, personId).run(), null);
    const out: BindSplitPersonPhoneResponse = { status: "joined", phone: maskPhone(e164), userId: owner.user_id };
    return successResponse(out, requestId);
  }

  try {
    await db
      .prepare(
        `INSERT INTO split_placeholder_phones (org_id, group_id, placeholder_id, e164, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (org_id, placeholder_id) DO UPDATE SET group_id = excluded.group_id, e164 = excluded.e164,
           created_by = excluded.created_by, created_at = excluded.created_at`,
      )
      .bind(orgUuid, groupId, personId, e164, actor.subjectId, new Date().toISOString())
      .run();
  } catch {
    return errorResponse("unavailable", "Saving numbers isn't ready yet. Please try again in a minute.", 503, requestId);
  }
  const out: BindSplitPersonPhoneResponse = { status: "waiting", phone: maskPhone(e164), userId: null };
  return successResponse(out, requestId);
}

/** DELETE /groups/{id}/people/{person}/phone */
export async function unbindPersonPhone(
  db: D1Database,
  orgUuid: string,
  groupId: string,
  personId: string,
  actor: ActorContext,
  requestId: string,
) {
  const g = await guard(db, orgUuid, groupId, personId, actor, requestId);
  if (g.error) return g.error;
  await safe(() => db.prepare(`DELETE FROM split_placeholder_phones WHERE org_id = ? AND placeholder_id = ?`).bind(orgUuid, personId).run(), null);
  return successResponse({ phone: null }, requestId);
}

/**
 * Someone's verified number may be waiting for people in groups: they become
 * each of them. Runs whenever their phone is read or verified, so it covers a
 * phone sign-up too (identity writes the number; the app reads it right after).
 * Returns how many people they became.
 */
export async function joinWaitingPeople(db: D1Database, userId: string, deps: ImportedPeopleDeps): Promise<number> {
  if (!isAccount(userId)) return 0;
  return safe(async () => {
    const mine = await db.prepare(`SELECT e164 FROM split_phone_numbers WHERE user_id = ?`).bind(userId).first<{ e164: string }>();
    if (!mine) return 0;
    const waiting =
      (
        await db
          .prepare(`SELECT org_id, group_id, placeholder_id FROM split_placeholder_phones WHERE e164 = ? LIMIT 20`)
          .bind(mine.e164)
          .all<{ org_id: string; group_id: string; placeholder_id: string }>()
      ).results ?? [];
    if (waiting.length === 0) return 0;
    const name = (await deps.names(db, [userId])).get(userId) ?? "Friend";
    let joined = 0;
    for (const w of waiting) {
      const failed = await deps.claim(db, w.org_id, w.group_id, w.placeholder_id, asUser(userId), name, null, true);
      if (!failed) joined++;
      // Joined, or it can't happen (gone, both on one expense): don't try again on every read.
      await db.prepare(`DELETE FROM split_placeholder_phones WHERE org_id = ? AND placeholder_id = ?`).bind(w.org_id, w.placeholder_id).run();
    }
    return joined;
  }, 0);
}
