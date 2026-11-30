import type { Env } from "../env.js";
import { errorResponse, successResponse } from "../http.js";

/** Comma-separated ADMIN_EMAILS; a delegated actor (an assistant) never counts. */
export function isAdmin(env: Env, email: string | null, delegated: boolean): boolean {
  if (!email || delegated) return false;
  const list = (env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}

interface Count {
  n: number;
}
interface DayRow {
  day: string;
  n: number;
}

/**
 * Product usage across every account: totals, daily series for the window,
 * and what people use. Admins only (see isAdmin).
 */
export async function adminAnalytics(db: D1Database, url: URL, requestId: string): Promise<Response> {
  const days = Math.min(Math.max(Number(url.searchParams.get("days") ?? 30) || 30, 7), 180);
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const d1 = new Date(Date.now() - 86_400_000).toISOString();
  const d7 = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const d30 = new Date(Date.now() - 30 * 86_400_000).toISOString();

  const one = (sql: string, ...b: unknown[]) =>
    db.prepare(sql).bind(...b).first<Count>().then((r) => Number(r?.n ?? 0));
  const series = (sql: string, ...b: unknown[]) =>
    db.prepare(sql).bind(...b).all<DayRow>().then((r) => r.results ?? []);
  const active = (from: string) =>
    one(`SELECT COUNT(DISTINCT user_id) AS n FROM identity_sessions WHERE last_seen_at >= ?`, from);

  try {
    const [
      users, groups, expenses, settlements, scans, sharedGroups,
      dau, wau, mau, newUsers, newExpenses, volume,
      signups, activeDaily, expensesDaily, settlementsDaily, scansDaily,
      currencies, categories, groupSizes, recent, top,
    ] = await Promise.all([
      one(`SELECT COUNT(*) AS n FROM identity_users WHERE status = 'active'`),
      one(`SELECT COUNT(*) AS n FROM split_groups WHERE archived_at IS NULL`),
      one(`SELECT COUNT(*) AS n FROM split_expenses WHERE deleted_at IS NULL`),
      one(`SELECT COUNT(*) AS n FROM split_settlements WHERE deleted_at IS NULL`),
      one(`SELECT COUNT(*) AS n FROM split_bills`),
      one(
        `SELECT COUNT(DISTINCT g.id) AS n FROM split_groups g JOIN split_group_members m ON m.group_id = g.id
         WHERE g.archived_at IS NULL AND m.user_id LIKE 'usr_%' AND m.user_id != g.created_by`,
      ),
      active(d1),
      active(d7),
      active(d30),
      one(`SELECT COUNT(*) AS n FROM identity_users WHERE created_at >= ?`, since),
      one(`SELECT COUNT(*) AS n FROM split_expenses WHERE deleted_at IS NULL AND created_at >= ?`, since),
      db
        .prepare(
          `SELECT currency, SUM(amount_cents) AS cents FROM split_expenses
           WHERE deleted_at IS NULL AND created_at >= ? GROUP BY currency ORDER BY cents DESC LIMIT 5`,
        )
        .bind(since)
        .all<{ currency: string; cents: number }>()
        .then((r) => r.results ?? []),
      series(`SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM identity_users WHERE created_at >= ? GROUP BY day`, since),
      series(
        `SELECT substr(created_at, 1, 10) AS day, COUNT(DISTINCT created_by) AS n FROM split_expenses
         WHERE created_at >= ? GROUP BY day`,
        since,
      ),
      series(`SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM split_expenses WHERE created_at >= ? GROUP BY day`, since),
      series(`SELECT substr(settled_at, 1, 10) AS day, COUNT(*) AS n FROM split_settlements WHERE settled_at >= ? GROUP BY day`, since),
      series(`SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM split_bills WHERE created_at >= ? GROUP BY day`, since),
      db
        .prepare(
          `SELECT currency AS label, COUNT(*) AS n FROM split_expenses WHERE deleted_at IS NULL AND created_at >= ?
           GROUP BY currency ORDER BY n DESC LIMIT 6`,
        )
        .bind(since)
        .all<{ label: string; n: number }>()
        .then((r) => r.results ?? []),
      db
        .prepare(
          `SELECT COALESCE(category, 'general') AS label, COUNT(*) AS n FROM split_expenses
           WHERE deleted_at IS NULL AND created_at >= ? GROUP BY label ORDER BY n DESC LIMIT 8`,
        )
        .bind(since)
        .all<{ label: string; n: number }>()
        .then((r) => r.results ?? []),
      db
        .prepare(
          `SELECT CASE WHEN c <= 2 THEN '2' WHEN c <= 4 THEN '3–4' WHEN c <= 8 THEN '5–8' ELSE '9+' END AS label, COUNT(*) AS n
           FROM (SELECT g.id, COUNT(m.id) AS c FROM split_groups g LEFT JOIN split_group_members m ON m.group_id = g.id
                 WHERE g.archived_at IS NULL GROUP BY g.id)
           GROUP BY label ORDER BY MIN(c)`,
        )
        .all<{ label: string; n: number }>()
        .then((r) => r.results ?? []),
      db
        .prepare(
          `SELECT u.email, u.created_at AS createdAt,
             (SELECT MAX(last_seen_at) FROM identity_sessions s WHERE s.user_id = u.id) AS lastSeenAt
           FROM identity_users u ORDER BY u.created_at DESC LIMIT 15`,
        )
        .all<{ email: string; createdAt: string; lastSeenAt: string | null }>()
        .then((r) => r.results ?? []),
      db
        .prepare(
          `SELECT u.email, COUNT(e.id) AS expenses FROM split_expenses e JOIN identity_users u ON 'usr_' || lower(replace(u.id, '-', '')) = e.created_by
           WHERE e.deleted_at IS NULL AND e.created_at >= ? GROUP BY u.id ORDER BY expenses DESC LIMIT 10`,
        )
        .bind(since)
        .all<{ email: string; expenses: number }>()
        .then((r) => r.results ?? []),
    ]);

    // Every day in the window, zeros included, so charts don't skip.
    const dayKeys: string[] = [];
    for (let i = days - 1; i >= 0; i--) dayKeys.push(new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10));
    const fill = (rows: DayRow[]) => {
      const m = new Map(rows.map((r) => [r.day, Number(r.n)]));
      return dayKeys.map((d) => m.get(d) ?? 0);
    };

    return successResponse(
      {
        generatedAt: new Date().toISOString(),
        days,
        totals: { users, groups, sharedGroups, expenses, settlements, scans, dau, wau, mau, newUsers, newExpenses },
        volume: volume.map((v) => ({ currency: v.currency, cents: Number(v.cents) })),
        daily: {
          days: dayKeys,
          signups: fill(signups),
          activeUsers: fill(activeDaily),
          expenses: fill(expensesDaily),
          settlements: fill(settlementsDaily),
          scans: fill(scansDaily),
        },
        breakdowns: { currencies, categories, groupSizes },
        recentSignups: recent,
        topUsers: top,
      },
      requestId,
    );
  } catch (err) {
    console.error("admin analytics failed", err);
    return errorResponse("internal_error", "Could not build analytics", 500, requestId);
  }
}
