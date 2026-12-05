import {
  DELEGATION_ERROR_REASONS,
  DELEGATION_TOKEN_PREFIX,
  type DelegationScope,
} from "@saas/contracts/delegations";
import { errorResponse } from "./http";

// What a delegated token may do (ported from Cookpool MC-2). This is the
// security boundary for assistants: an allowlist by method and whole path,
// and anything else is 403 `forbidden` with `details.reason: "scope"`.
//
// Enforced twice, both before any facade forwards:
//   1. index.ts — a `sps_dlg_` bearer on a method and path no scope allows is
//      refused before dispatch, with no identity call; one that some scope
//      allows is resolved there, so (2) runs before idempotency replay;
//   2. resolveActor — every actor identity resolves with a `delegation` is
//      held to its own scopes, whichever facade asked.
//
// Never allowed, by having no entry: /v1/auth/… (the delegation routes
// included), organization create/edit/delete, members, invitations, API keys,
// billing, config, webhooks, integrations, notifications, metering, audit,
// projects, and in the splits API: deleting or restoring a payment (and
// recording one, except for a partner app: see below), payment-handle writes, group delete (archive), friend
// changes, invite preview/join/claim, personal invites, invite codes, recurring
// expense writes, the Splitwise import and the export, and the inbox
// (notifications, notification preferences, reminders).
//
// Group create/edit and group membership changes, scanning and saving a
// bill, and recording a payment the person is part of, are `splits.apps`
// only (HB-4): a partner app's scope, which the
// assistant flow cannot grant. PATCH /groups/{id} edits name, type, icon,
// currency and simplify-debts; it cannot archive (that is DELETE, refused).
//
// Paths are matched whole (anchored). An id segment is one path segment.

interface AllowEntry {
  /** Every one of these is needed. */
  scopes: readonly DelegationScope[];
  methods: readonly string[];
  pattern: RegExp;
  /** For tests. */
  name: string;
}

const SPLITS = "^/v1/organizations/[^/]+/splits";
const ID = "[^/]+";

function splits(rest: string): RegExp {
  return new RegExp(`${SPLITS}${rest}$`);
}

export const DELEGATION_ALLOWLIST: readonly AllowEntry[] = [
  // splits.read — which groups (organizations) the person is in, then reads.
  { name: "organizations", scopes: ["splits.read"], methods: ["GET"], pattern: /^\/v1\/organizations$/ },
  { name: "splits.groups", scopes: ["splits.read"], methods: ["GET"], pattern: splits("/groups") },
  { name: "splits.group", scopes: ["splits.read"], methods: ["GET"], pattern: splits(`/groups/${ID}`) },
  { name: "splits.group.balances", scopes: ["splits.read"], methods: ["GET"], pattern: splits(`/groups/${ID}/balances`) },
  { name: "splits.friends", scopes: ["splits.read"], methods: ["GET"], pattern: splits("/friends") },
  { name: "splits.balances", scopes: ["splits.read"], methods: ["GET"], pattern: splits("/balances") },
  { name: "splits.expenses", scopes: ["splits.read"], methods: ["GET"], pattern: splits("/expenses") },
  { name: "splits.expense", scopes: ["splits.read"], methods: ["GET"], pattern: splits(`/expenses/${ID}`) },
  { name: "splits.expense.comments", scopes: ["splits.read"], methods: ["GET"], pattern: splits(`/expenses/${ID}/comments`) },
  { name: "splits.expense.history", scopes: ["splits.read"], methods: ["GET"], pattern: splits(`/expenses/${ID}/history`) },
  { name: "splits.settlements", scopes: ["splits.read"], methods: ["GET"], pattern: splits("/settlements") },
  {
    name: "splits.settlement.comments",
    scopes: ["splits.read"],
    methods: ["GET"],
    pattern: splits(`/settlements/${ID}/comments`),
  },
  { name: "splits.activity", scopes: ["splits.read"], methods: ["GET"], pattern: splits("/activity") },
  { name: "splits.recurring", scopes: ["splits.read"], methods: ["GET"], pattern: splits("/recurring") },
  { name: "splits.payment_handles", scopes: ["splits.read"], methods: ["GET"], pattern: splits("/payment-handles") },

  // splits.write — expenses and comments; never a payment.
  { name: "splits.expenses.create", scopes: ["splits.write"], methods: ["POST"], pattern: splits("/expenses") },
  // DELETE takes `?restore=1` to restore; the query string is not part of the match.
  {
    name: "splits.expense.write",
    scopes: ["splits.write"],
    methods: ["PATCH", "DELETE"],
    pattern: splits(`/expenses/${ID}`),
  },
  {
    name: "splits.expense.comments.create",
    scopes: ["splits.write"],
    methods: ["POST"],
    pattern: splits(`/expenses/${ID}/comments`),
  },
  {
    name: "splits.settlement.comments.create",
    scopes: ["splits.write"],
    methods: ["POST"],
    pattern: splits(`/settlements/${ID}/comments`),
  },

  // splits.apps — partner apps (HB-4, spliteco-hub design §4–§5).
  { name: "splits.groups.create", scopes: ["splits.apps"], methods: ["POST"], pattern: splits("/groups") },
  { name: "splits.group.edit", scopes: ["splits.apps"], methods: ["PATCH"], pattern: splits(`/groups/${ID}`) },
  { name: "splits.group.members.add", scopes: ["splits.apps"], methods: ["POST"], pattern: splits(`/groups/${ID}/members`) },
  {
    name: "splits.group.member.remove",
    scopes: ["splits.apps"],
    methods: ["DELETE"],
    pattern: splits(`/groups/${ID}/members/${ID}`),
  },
  // Scans count against the person (actor.subjectId) exactly as in the app.
  { name: "splits.scan", scopes: ["splits.apps"], methods: ["POST"], pattern: splits("/scan") },
  // Saving a scanned bill with its photo; counts against the person's receipt storage.
  { name: "splits.bills.save", scopes: ["splits.apps"], methods: ["POST"], pattern: splits("/bills") },
  // Recording a payment ("Settle up" in a partner app such as Paytrol). Create
  // only — never delete or restore — and projects-worker holds a partner app to
  // payments the person is part of (from or to them).
  { name: "splits.settlements.create", scopes: ["splits.apps"], methods: ["POST"], pattern: splits("/settlements") },
];

function entryFor(method: string, pathname: string): AllowEntry | null {
  for (const entry of DELEGATION_ALLOWLIST) {
    if (entry.methods.includes(method) && entry.pattern.test(pathname)) return entry;
  }
  return null;
}

/** Does any scope allow this method and path? (The pre-dispatch gate, before the token is resolved.) */
export function isDelegationRoute(method: string, pathname: string): boolean {
  return entryFor(method, pathname) !== null;
}

/** Do these scopes allow this method and path? */
export function isDelegationAllowed(method: string, pathname: string, scopes: readonly string[]): boolean {
  const entry = entryFor(method, pathname);
  return entry !== null && entry.scopes.every((s) => scopes.includes(s));
}

/**
 * Does this request carry a delegated token? Any Authorization header that
 * mentions the prefix counts, however it is spelled around it, so no variant
 * of the header slips past the gate to a facade that forwards it raw.
 */
export function hasDelegatedBearer(request: Request): boolean {
  const header = request.headers.get("authorization");
  return header !== null && header.includes(DELEGATION_TOKEN_PREFIX);
}

/** Is this bearer token a delegated one? */
export function isDelegatedToken(token: string | null): boolean {
  return token !== null && token.startsWith(DELEGATION_TOKEN_PREFIX);
}

export function scopeRefused(requestId: string): Response {
  return errorResponse("forbidden", "This assistant's access does not allow that", 403, requestId, {
    reason: DELEGATION_ERROR_REASONS.SCOPE,
  });
}
