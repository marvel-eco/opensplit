/**
 * D1 read replication, client side: the API answers reads from a nearby
 * replica and returns a bookmark of how far its data goes. Sending the newest
 * bookmark back with every request means a replica never shows you data older
 * than your own last save.
 */
const HEADER = "x-d1-bookmark";
const KEY = "spliteco.d1Bookmark";
let latest: string | null = null;

function load(): string | null {
  if (latest !== null) return latest;
  try {
    latest = window.sessionStorage.getItem(KEY);
  } catch {
    latest = null;
  }
  return latest;
}

function remember(bookmark: string): void {
  // Bookmarks sort by position; keep the newest one seen.
  if (latest && bookmark <= latest) return;
  latest = bookmark;
  try {
    window.sessionStorage.setItem(KEY, bookmark);
  } catch {
    /* storage blocked: memory only */
  }
}

/** A fetch that carries the bookmark out and remembers the one that comes back. */
export const bookmarkedFetch: typeof fetch = async (input, init) => {
  const bookmark = typeof window === "undefined" ? null : load();
  let req = init;
  if (bookmark) {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has(HEADER)) headers.set(HEADER, bookmark);
    req = { ...init, headers };
  }
  const res = await fetch(input, req);
  const next = res.headers.get(HEADER);
  if (next) remember(next);
  return res;
};
