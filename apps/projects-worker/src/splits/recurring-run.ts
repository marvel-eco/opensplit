import type { CreateSplitExpenseRequest, RecurringCadence } from "@saas/contracts/splits";
import type { Env } from "../env.js";
import { createNotifications } from "./notifications.js";
import { saveRecurringExpense } from "./router.js";

// The daily repeating-expenses job (AU-2), run by the cron in scheduled.ts.
//
// A rule is due when it is active and next_run_date is today (UTC) or earlier.
// For each due rule, in this order:
//
// 1. Can it run? Its group must exist and not be archived, and its creator and
//    everyone in its template must still be members. If not, the rule is
//    paused and its creator told once. It is not retried every day.
// 2. Which date? The most recent due date, never more than one: a rule that is
//    months overdue adds one expense, not one per missed period.
// 3. Save the expense for that date, unless the rule already has one on it
//    (the expense that started the rule is its first run). Migration 410's
//    unique index on (recurring_rule_id, expense_date) makes a second save for
//    one date impossible, whatever this code believes.
// 4. Move next_run_date to the first date after today.
//
// D1 has no transactions across statements. The expense is saved before the
// rule moves on, so a crash between the two leaves a rule that is still due
// with its expense already there: the next run only moves the date.
//
// The select reads anchor_day, which arrives with migration 410. A worker
// that deploys before the migration fails here, is logged, and tries again
// the next day; it never adds expenses without the unique index in place.

/** Rules handled per run: the next day's run takes the rest. */
const BATCH = 500;
/** D1 allows 100 bound values in a statement. */
const IN_CHUNK = 90;
/** Periods stepped through for one rule. A weekly rule 190 years overdue is not real. */
const MAX_STEPS = 10_000;
/** The expense that started a rule is saved moments before the rule. */
const FIRST_EXPENSE_WINDOW_MS = 15 * 60 * 1000;

export interface RecurringRunResult {
  /** Rules that were due. */
  due: number;
  /** Expenses added. */
  created: number;
  /** Rules that already had their expense for the date, and only moved on. */
  skipped: number;
  /** Rules paused because they can no longer run. */
  paused: number;
  /** Rules that threw; they stay due and are tried again the next day. */
  failed: number;
}

interface RuleRow {
  id: string;
  org_id: string;
  group_id: string | null;
  description: string;
  currency: string;
  amount_cents: number;
  template_json: string;
  cadence: RecurringCadence;
  next_run_date: string;
  anchor_day: number | null;
  created_by: string;
  created_at: string;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (n: number, width = 2) => String(n).padStart(width, "0");
const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");
const quoted = (text: string) => `“${text}”`;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The day of the month in an ISO date; 0 when it is not one. */
export function dayOf(date: string): number {
  const m = DATE_RE.exec(date);
  return m ? Number(m[3]) : 0;
}

/**
 * The date after `date` for a cadence. Monthly and yearly aim for
 * `anchorDay` and settle for the month's last day when it is shorter: the
 * 31st gives 28 Feb, then 31 Mar. Dates are ISO (YYYY-MM-DD) and compare as
 * strings.
 */
export function nextDate(date: string, cadence: RecurringCadence, anchorDay: number): string {
  const m = DATE_RE.exec(date);
  if (!m) throw new Error(`not a date: ${date}`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (cadence === "weekly" || cadence === "biweekly") {
    return new Date(Date.UTC(year, month - 1, day + (cadence === "weekly" ? 7 : 14))).toISOString().slice(0, 10);
  }
  const months = year * 12 + (month - 1) + (cadence === "monthly" ? 1 : 12);
  const y = Math.floor(months / 12);
  const mo = (months % 12) + 1;
  return `${pad(y, 4)}-${pad(mo)}-${pad(Math.min(anchorDay, daysInMonth(y, mo)))}`;
}

/**
 * For a rule due on `from`: the most recent due date on or before `today`
 * (`run`) and the first one after it (`next`). No backfill: the dates between
 * are passed over.
 */
export function dueDates(from: string, cadence: RecurringCadence, anchorDay: number, today: string): { run: string; next: string } {
  let run = from;
  let next = nextDate(run, cadence, anchorDay);
  for (let i = 0; next <= today; i++) {
    if (i >= MAX_STEPS) throw new Error(`rule is too far behind: ${from}`);
    run = next;
    next = nextDate(run, cadence, anchorDay);
  }
  return { run, next };
}

function parseTemplate(raw: string): CreateSplitExpenseRequest | null {
  try {
    const t = JSON.parse(raw) as CreateSplitExpenseRequest;
    return t && typeof t === "object" && !Array.isArray(t) ? t : null;
  } catch {
    return null;
  }
}

/** Everyone a rule's expense involves: its creator, who paid and who shares it. */
function peopleOf(rule: RuleRow, template: CreateSplitExpenseRequest): string[] {
  const ids = new Set<string>([rule.created_by]);
  if (typeof template.paidByUserId === "string" && template.paidByUserId) ids.add(template.paidByUserId);
  for (const p of Array.isArray(template.payers) ? template.payers : []) if (typeof p?.userId === "string") ids.add(p.userId);
  for (const p of Array.isArray(template.participants) ? template.participants : []) if (typeof p?.userId === "string") ids.add(p.userId);
  return [...ids];
}

/** Why a rule can't run, in words for its creator; null when it can. */
async function blocked(db: D1Database, rule: RuleRow, template: CreateSplitExpenseRequest | null): Promise<string | null> {
  if (!template) return "Its details could not be read.";
  if (!rule.group_id) return null; // between friends: there is no group to have left
  const group = await db
    .prepare(`SELECT name, archived_at FROM split_groups WHERE id = ? AND org_id = ?`)
    .bind(rule.group_id, rule.org_id)
    .first<{ name: string; archived_at: string | null }>();
  if (!group) return "Its group no longer exists.";
  if (group.archived_at) return `${quoted(group.name)} is archived.`;

  const people = peopleOf(rule, template);
  const members = new Set<string>();
  for (let i = 0; i < people.length; i += IN_CHUNK) {
    const part = people.slice(i, i + IN_CHUNK);
    const rows = await db
      .prepare(`SELECT user_id FROM split_group_members WHERE org_id = ? AND group_id = ? AND user_id IN (${marks(part.length)})`)
      .bind(rule.org_id, rule.group_id, ...part)
      .all<{ user_id: string }>();
    for (const r of rows.results ?? []) members.add(r.user_id);
  }
  const gone = people.filter((id) => !members.has(id));
  if (gone.length === 0) return null;
  if (gone.includes(rule.created_by)) return `You are no longer in ${quoted(group.name)}.`;
  return gone.length === 1
    ? `Someone it is split with is no longer in ${quoted(group.name)}.`
    : `${gone.length} people it is split with are no longer in ${quoted(group.name)}.`;
}

async function pause(db: D1Database, rule: RuleRow, reason: string, now: Date): Promise<boolean> {
  const res = await db
    .prepare(`UPDATE split_recurring_rules SET active = 0, updated_at = ? WHERE id = ? AND active = 1`)
    .bind(now.toISOString(), rule.id)
    .run();
  if (!res.meta?.changes) return false; // someone paused or deleted it meanwhile
  const group = rule.group_id
    ? await db.prepare(`SELECT name FROM split_groups WHERE id = ?`).bind(rule.group_id).first<{ name: string }>()
    : null;
  // The inbox is a courtesy: the rule stays paused even if the notice fails.
  await createNotifications(db, rule.org_id, [
    {
      recipientUserId: rule.created_by,
      type: "reminder",
      title: `${quoted(rule.description)} has stopped repeating`,
      body: `${reason} It is paused: you can turn it back on in Account → Recurring expenses.`,
      groupId: group ? rule.group_id : null,
      groupName: group?.name ?? null,
      actorUserId: "spliteco",
      actorName: "SplitEco",
      amountCents: rule.amount_cents,
      currency: rule.currency,
    },
  ]).catch((err: unknown) => console.warn("recurring.run: notify failed", err));
  return true;
}

/**
 * Does the rule already have its expense for `date`? Linked expenses count,
 * deleted ones too. A rule that has never run may have been started by an
 * expense that was not linked to it (rules made before AU-2, or by an app
 * that has not updated): that expense is found by its creator, group and date,
 * and either the template's description and amount or having been saved just
 * before the rule. It is linked, so it is found directly from then on.
 */
async function hasExpenseOn(db: D1Database, rule: RuleRow, date: string): Promise<boolean> {
  const linked = await db
    .prepare(`SELECT 1 AS ok FROM split_expenses WHERE recurring_rule_id = ? AND expense_date = ? LIMIT 1`)
    .bind(rule.id, date)
    .first<{ ok: number }>();
  if (linked) return true;
  const any = await db
    .prepare(`SELECT 1 AS ok FROM split_expenses WHERE recurring_rule_id = ? LIMIT 1`)
    .bind(rule.id)
    .first<{ ok: number }>();
  if (any) return false;
  const made = new Date(rule.created_at).getTime();
  const first = await db
    .prepare(
      `SELECT id FROM split_expenses
       WHERE org_id = ? AND created_by = ? AND COALESCE(group_id, '') = ? AND expense_date = ? AND recurring_rule_id IS NULL
         AND ((description = ? AND amount_cents = ? AND currency = ?) OR (created_at >= ? AND created_at <= ?))
       ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(
      rule.org_id,
      rule.created_by,
      rule.group_id ?? "",
      date,
      rule.description,
      rule.amount_cents,
      rule.currency,
      new Date(made - FIRST_EXPENSE_WINDOW_MS).toISOString(),
      rule.created_at,
    )
    .first<{ id: string }>();
  if (!first) return false;
  await db.prepare(`UPDATE split_expenses SET recurring_rule_id = ? WHERE id = ? AND recurring_rule_id IS NULL`).bind(rule.id, first.id).run();
  return true;
}

type Outcome = "created" | "skipped" | "paused" | "none";

async function runRule(db: D1Database, rule: RuleRow, today: string, now: Date, env: Env | undefined): Promise<Outcome> {
  const template = parseTemplate(rule.template_json);
  const reason = await blocked(db, rule, template);
  if (reason || !template) return (await pause(db, rule, reason ?? "Its details could not be read.", now)) ? "paused" : "none";

  const anchorDay = rule.anchor_day && rule.anchor_day >= 1 && rule.anchor_day <= 31 ? rule.anchor_day : dayOf(rule.next_run_date);
  const { run, next } = dueDates(rule.next_run_date, rule.cadence, anchorDay, today);

  let outcome: Outcome = "skipped";
  if (!(await hasExpenseOn(db, rule, run))) {
    const saved = await saveRecurringExpense(
      db,
      rule.org_id,
      { id: rule.id, createdBy: rule.created_by },
      // The rule's own group wins over the template's.
      { ...template, groupId: rule.group_id },
      run,
      env,
    );
    if (saved.ok) outcome = "created";
    else if (!saved.duplicate) {
      // The save path refused it (a split that no longer adds up, say): pause, don't retry daily.
      return (await pause(db, rule, "It could not be saved as it is.", now)) ? "paused" : "none";
    }
  }
  // Only if the rule is where we found it: an edit made meanwhile wins.
  await db
    .prepare(
      `UPDATE split_recurring_rules SET next_run_date = ?, anchor_day = ?, updated_at = ?
       WHERE id = ? AND next_run_date = ? AND active = 1`,
    )
    .bind(next, anchorDay, now.toISOString(), rule.id, rule.next_run_date)
    .run();
  return outcome;
}

/**
 * Add every repeating expense that is due on `now`'s UTC date. Safe to run
 * again the same day: a rule that ran has moved past today. `env` is only for
 * the live event; without it the expenses are saved all the same.
 */
export async function runRecurring(db: D1Database, now: Date, env?: Env): Promise<RecurringRunResult> {
  const today = now.toISOString().slice(0, 10);
  const rows = await db
    .prepare(
      `SELECT id, org_id, group_id, description, currency, amount_cents, template_json, cadence, next_run_date, anchor_day, created_by, created_at
       FROM split_recurring_rules WHERE active = 1 AND next_run_date <= ?
       ORDER BY next_run_date, id LIMIT ?`,
    )
    .bind(today, BATCH)
    .all<RuleRow>();
  const rules = rows.results ?? [];
  const result: RecurringRunResult = { due: rules.length, created: 0, skipped: 0, paused: 0, failed: 0 };
  for (const rule of rules) {
    try {
      const outcome = await runRule(db, rule, today, now, env);
      if (outcome !== "none") result[outcome] += 1;
    } catch (err) {
      // One bad rule must not stop the rest.
      result.failed += 1;
      console.warn(JSON.stringify({ job: "recurring.run", rule: rule.id, failed: true, reason: err instanceof Error ? err.message.slice(0, 300) : String(err) }));
    }
  }
  return result;
}
