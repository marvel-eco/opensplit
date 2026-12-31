/**
 * Splits without a group (epic ungrouped-splits, UG-2).
 *
 * An expense or payment with no group is stored in the org of the person who
 * added it. Each person in it sees it as well, whichever org they are in;
 * nobody else does. This file is the one place that says who that is:
 *
 * - an expense: whoever paid part of it or has a share in it;
 * - a payment: the two people in it, and only when one of them recorded it. A
 *   note someone else made of a payment between two others stays theirs.
 *
 * `user` is SQL for the person: `?`, `?2` or `:me`. Each condition mentions it
 * twice, so a plain `?` takes two binds.
 */

/** Ids of the expenses `user` paid for or has a share in. */
export const inSplitSql = (user: string): string =>
  `SELECT expense_id FROM split_expense_shares WHERE user_id = ${user} UNION SELECT expense_id FROM split_expense_payers WHERE user_id = ${user}`;

/** An expense without a group that `user` is in. `t` is the table's alias with its dot. */
export const ungroupedExpense = (user: string, t = ""): string => `(${t}group_id IS NULL AND ${t}id IN (${inSplitSql(user)}))`;

/** A payment without a group that `user` made or received. Two arms, so each can use its index. */
export const ungroupedPayment = (user: string, t = ""): string => {
  const arm = (col: string) =>
    `(${t}${col} = ${user} AND ${t}group_id IS NULL AND ${t}created_by IN (${t}from_user_id, ${t}to_user_id))`;
  return `${arm("from_user_id")} OR ${arm("to_user_id")}`;
};

/**
 * The org of an expense or payment without a group, if `userId` is in it.
 * Null for anyone else, for one in a group and for one that doesn't exist, so
 * a caller can't tell those apart.
 */
export async function ungroupedOrg(
  db: D1Database,
  table: "split_expenses" | "split_settlements",
  id: string,
  userId: string,
): Promise<string | null> {
  const mine = table === "split_expenses" ? ungroupedExpense("?") : ungroupedPayment("?");
  const row = await db
    .prepare(`SELECT org_id FROM ${table} WHERE id = ? AND (${mine})`)
    .bind(id, userId, userId)
    .first<{ org_id: string }>();
  return row?.org_id ?? null;
}

/** Groups in someone else's org that you are a member of. `?1` is your own org, `?2` is you. */
export const SHARED_GROUPS_SQL = `SELECT sm.group_id FROM split_group_members sm JOIN split_groups sg ON sg.id = sm.group_id
  WHERE sm.user_id = ?2 AND sg.org_id != ?1 AND sg.archived_at IS NULL`;
