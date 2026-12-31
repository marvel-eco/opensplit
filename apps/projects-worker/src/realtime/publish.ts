import type { Env } from "../env.js";
import type { RealtimeEvent } from "./hub.js";

/**
 * After a successful splits write, tell everyone it touches (realtime-sync
 * RT-2). Events are thin — what changed, in which group, by whom — and the
 * app re-reads through the API, so permissions and balance maths stay here.
 *
 * Recipients: the group's members with an account, the people on the
 * expense or payment (1:1 ones have no group), and the actor (their other
 * devices). Runs after the response, in the background.
 */
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

interface Derived {
  event: RealtimeEvent;
  people: string[];
  /** For comments: find the group, or without one the people, from the expense or payment. */
  lookup?: { table: "split_expenses" | "split_settlements" | "split_events"; id: string };
}

const MAX_RECIPIENTS = 60;

export function deriveEvent(method: string, subPath: string, data: Json | undefined, actorId: string): Derived | null {
  const by = actorId;
  const seg = subPath.split("/").filter(Boolean); // e.g. ["expenses","exp_1","comments"]
  const expensePeople = (e: Json | undefined) => [
    ...((e?.payers as Json[] | undefined) ?? []).map((p) => p.userId as string),
    ...((e?.shares as Json[] | undefined) ?? []).map((s) => s.userId as string),
  ];

  if (seg[0] === "expenses") {
    if (seg.length === 1 && method === "POST") {
      const e = data?.expense;
      return e ? { event: { type: "expense.added", groupId: e.groupId ?? null, id: e.id, by }, people: expensePeople(e) } : null;
    }
    if (seg.length === 2 && (method === "PATCH" || method === "DELETE")) {
      const e = data?.expense;
      const type = method === "PATCH" ? "expense.updated" : e?.deletedAt ? "expense.deleted" : "expense.updated";
      return e ? { event: { type, groupId: e.groupId ?? null, id: e.id, by }, people: expensePeople(e) } : null;
    }
    if (seg.length === 3 && seg[2] === "comments" && method === "POST") {
      return { event: { type: "comment.added", id: seg[1] ?? null, by }, people: [], lookup: { table: "split_expenses", id: seg[1]! } };
    }
    return null;
  }
  if (seg[0] === "settlements") {
    if (seg.length === 1 && method === "POST") {
      const s = data?.settlement;
      return s
        ? { event: { type: "payment.added", groupId: s.groupId ?? null, id: s.id, by }, people: [s.fromUserId, s.toUserId] }
        : null;
    }
    if (seg.length === 2 && method === "DELETE") {
      return { event: { type: "payment.deleted", id: seg[1] ?? null, by }, people: [], lookup: { table: "split_settlements", id: seg[1]! } };
    }
    if (seg.length === 3 && seg[2] === "comments" && method === "POST") {
      return { event: { type: "comment.added", id: seg[1] ?? null, by }, people: [], lookup: { table: "split_settlements", id: seg[1]! } };
    }
    return null;
  }
  if (seg[0] === "payment-requests" && method !== "GET") {
    const s = data?.settlement;
    if (s) return { event: { type: "payment.added", groupId: s.groupId ?? null, id: s.id, by }, people: [s.fromUserId, s.toUserId] };
    const r = data?.request;
    return r ? { event: { type: "request.changed", id: r.id, by }, people: [] } : null;
  }
  if (seg[0] === "groups") {
    if (seg.length === 1 && method === "POST") {
      const g = data?.group;
      return g ? { event: { type: "group.changed", groupId: g.id, id: g.id, by }, people: [] } : null;
    }
    if (seg[1] && ["PATCH", "DELETE", "POST"].includes(method) && seg[2] !== "invite-code") {
      // Group edits, members added/removed, events, claims.
      return { event: { type: "group.changed", groupId: seg[1], id: seg[1] ?? null, by }, people: [] };
    }
    return null;
  }
  if (seg[0] === "events" && seg[1] && (method === "PATCH" || method === "DELETE")) {
    return { event: { type: "group.changed", id: seg[1] ?? null, by }, people: [], lookup: { table: "split_events", id: seg[1] } };
  }
  if (seg[0] === "invites" && seg[2] === "join" && method === "POST") {
    const g = data?.group;
    return g ? { event: { type: "member.joined", groupId: g.id, id: g.id, by }, people: [] } : null;
  }
  return null;
}

export async function publishWrite(
  env: Env,
  db: D1Database,
  method: string,
  subPath: string,
  response: Response,
  actorId: string,
): Promise<void> {
  if (!env.REALTIME_HUB || method === "GET" || response.status >= 300) return;
  let data: Json | undefined;
  try {
    data = ((await response.clone().json()) as { data?: Json }).data;
  } catch {
    return;
  }
  const derived = deriveEvent(method, subPath, data, actorId);
  if (!derived) return;
  const started = Date.now();

  let groupId = derived.event.groupId ?? null;
  if (!groupId && derived.lookup) {
    const row = await db
      .prepare(`SELECT group_id FROM ${derived.lookup.table} WHERE id = ?`)
      .bind(derived.lookup.id)
      .first<{ group_id: string | null }>();
    groupId = row?.group_id ?? null;
  }
  const people = new Set<string>([actorId, ...derived.people]);
  // UG-2: without a group, the people on it come from the expense or payment itself.
  if (!groupId && derived.lookup && derived.lookup.table !== "split_events") {
    const res = await (derived.lookup.table === "split_expenses"
      ? db
          .prepare(`SELECT user_id FROM split_expense_shares WHERE expense_id = ?1 UNION SELECT user_id FROM split_expense_payers WHERE expense_id = ?1`)
          .bind(derived.lookup.id)
      : db
          .prepare(`SELECT from_user_id AS user_id FROM split_settlements WHERE id = ?1 UNION SELECT to_user_id FROM split_settlements WHERE id = ?1`)
          .bind(derived.lookup.id)
    ).all<{ user_id: string }>();
    for (const r of res.results ?? []) people.add(r.user_id);
  }
  if (groupId) {
    const res = await db
      .prepare(`SELECT user_id FROM split_group_members WHERE group_id = ? AND user_id LIKE 'usr\\_%' ESCAPE '\\'`)
      .bind(groupId)
      .all<{ user_id: string }>();
    for (const r of res.results ?? []) people.add(r.user_id);
  }
  const recipients = [...people].filter((u) => typeof u === "string" && u.startsWith("usr_")).slice(0, MAX_RECIPIENTS);
  const event: RealtimeEvent = { ...derived.event, groupId };
  const hub = env.REALTIME_HUB;
  const results = await Promise.allSettled(recipients.map((u) => hub.get(hub.idFromName(u)).publish(event)));
  const failed = results.filter((r) => r.status === "rejected").length;
  // RT-5: one structured line per write, for Workers Logs.
  console.log(
    JSON.stringify({ level: failed ? "warn" : "info", msg: "realtime.publish", type: event.type, recipients: recipients.length, failed, ms: Date.now() - started }),
  );
}
