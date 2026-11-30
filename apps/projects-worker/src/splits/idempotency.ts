/**
 * Idempotent splits writes. A write carrying an `Idempotency-Key` header runs
 * once per (person, key): a repeat — a double tap, or a retry after a slow
 * network — gets the first response back instead of a second expense. A
 * repeat that arrives while the first is still running waits for it.
 */

const KEY_RE = /^[A-Za-z0-9_.:-]{8,128}$/;
const TTL_MS = 24 * 60 * 60 * 1000;
const WAIT_MS = 8000;
const POLL_MS = 150;

interface Row {
  method: string;
  path: string;
  status: number | null;
  body: string | null;
}

function replay(row: Row): Response {
  return new Response(row.body ?? "", {
    status: row.status ?? 200,
    headers: { "content-type": "application/json", "idempotent-replayed": "true" },
  });
}

function conflict(message: string, status = 409): Response {
  return Response.json({ error: { code: "idempotency_conflict", message } }, { status });
}

export async function withIdempotency(
  request: Request,
  db: D1Database,
  userId: string,
  run: () => Promise<Response>,
): Promise<Response> {
  const key = request.headers.get("idempotency-key");
  if (!key || request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS") return run();
  if (!KEY_RE.test(key)) return run();
  const path = new URL(request.url).pathname;
  const now = Date.now();

  let claimed = false;
  try {
    const res = await db
      .prepare(
        `INSERT INTO split_idempotency (user_id, key, method, path, status, body, created_at)
         VALUES (?, ?, ?, ?, NULL, NULL, ?) ON CONFLICT (user_id, key) DO NOTHING`,
      )
      .bind(userId, key, request.method, path, new Date(now).toISOString())
      .run();
    claimed = (res.meta?.changes ?? 0) > 0;
  } catch {
    return run(); // table missing (an un-migrated DB): behave as before
  }

  if (!claimed) {
    // Someone (this person, a moment ago) already sent this key.
    const deadline = Date.now() + WAIT_MS;
    for (;;) {
      const row = await db
        .prepare(`SELECT method, path, status, body FROM split_idempotency WHERE user_id = ? AND key = ?`)
        .bind(userId, key)
        .first<Row>();
      if (!row) return run(); // released after a failure: try for real
      if (row.method !== request.method || row.path !== path) {
        return conflict("This Idempotency-Key was already used for a different request", 422);
      }
      if (row.status !== null) return replay(row);
      if (Date.now() > deadline) return conflict("The same action is still being saved. Try again in a moment.");
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  }

  let response: Response;
  try {
    response = await run();
  } catch (err) {
    await db.prepare(`DELETE FROM split_idempotency WHERE user_id = ? AND key = ?`).bind(userId, key).run();
    throw err;
  }
  if (response.status >= 500) {
    // Let a retry run for real.
    await db.prepare(`DELETE FROM split_idempotency WHERE user_id = ? AND key = ?`).bind(userId, key).run();
    return response;
  }
  const body = await response.clone().text();
  await db.batch([
    db.prepare(`UPDATE split_idempotency SET status = ?, body = ? WHERE user_id = ? AND key = ?`).bind(response.status, body, userId, key),
    db.prepare(`DELETE FROM split_idempotency WHERE created_at < ?`).bind(new Date(now - TTL_MS).toISOString()),
  ]);
  return response;
}
