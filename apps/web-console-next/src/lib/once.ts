/**
 * One write per user action, however many times it is triggered.
 *
 * `once(scope, payload, fn)` runs `fn(idempotencyKey)` for a given scope and
 * payload. While it runs, the same call gets the same promise (a double tap
 * does nothing extra). Shortly after it succeeds, the same call still gets
 * that result. After a failure, a retry reuses the key, so if the first
 * attempt did reach the server, the server replays it instead of saving twice.
 */
interface Entry {
  key: string;
  promise: Promise<unknown>;
  settledAt: number | null;
  failed: boolean;
}

const entries = new Map<string, Entry>();
const SUCCESS_WINDOW_MS = 4000;
const RETRY_WINDOW_MS = 60_000;

function newKey(): string {
  const c = globalThis.crypto;
  return typeof c?.randomUUID === "function"
    ? c.randomUUID()
    : `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export function once<T>(scope: string, payload: unknown, fn: (idempotencyKey: string) => Promise<T>): Promise<T> {
  const id = `${scope}:${JSON.stringify(payload ?? null)}`;
  const now = Date.now();
  for (const [k, e] of entries) if (e.settledAt && now - e.settledAt > RETRY_WINDOW_MS) entries.delete(k);

  const prev = entries.get(id);
  if (prev) {
    if (prev.settledAt === null) return prev.promise as Promise<T>;
    if (!prev.failed && now - prev.settledAt < SUCCESS_WINDOW_MS) return prev.promise as Promise<T>;
  }
  const key = prev?.failed ? prev.key : newKey();
  const entry: Entry = { key, promise: Promise.resolve(), settledAt: null, failed: false };
  entry.promise = fn(key).then(
    (v) => {
      entry.settledAt = Date.now();
      return v;
    },
    (err: unknown) => {
      entry.settledAt = Date.now();
      entry.failed = true;
      throw err;
    },
  );
  entries.set(id, entry);
  return entry.promise as Promise<T>;
}
