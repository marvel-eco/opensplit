/**
 * Back closes what is on top (epic mobile-apps, MB-22).
 *
 * SplitEco is one page whose sheets and pages are React state, so the
 * browser's history never knew about them: Android's Back, a browser's back
 * button and iOS Safari's edge swipe all left the app instead of closing the
 * sheet in front. This module gives every open "layer" (a sheet, a page that
 * slid in, a tab away from Home) one history entry:
 *
 * - opening a layer pushes an entry;
 * - Back pops the entry, and the top layer is closed;
 * - closing a layer any other way (its own ✕, Save, a tap elsewhere) removes
 *   an entry again, so Back never has a dead step.
 *
 * Entries are interchangeable: each only records how many layers were open
 * (`swBack` in its state). After any history move the stack is cut down to
 * the number the entry says, which also covers a browser's Forward button
 * (stepped back at once: a closed sheet can't be reopened from here) and a
 * reload (the leftover entries are rewound on start).
 *
 * The phone app has no browser chrome, and its web view does not handle the
 * system Back by itself, so the count is also sent to the shell
 * (`notify`), which then routes Back into `history.back()`.
 *
 * Leaving the page for another one (signing out) goes through `leavePage`: a
 * history move cancels a page load that has started, and everything open closes
 * as the page goes, so without it the load of /login never finished (MB-27).
 */

/** The part of `window.history` this needs; tests pass a fake. */
export interface BackHost {
  /** The current entry's state. */
  state(): unknown;
  /** Add an entry after the current one, same URL. */
  push(state: unknown): void;
  /** Move by `delta` entries; the host calls the `onPop` listener when it lands. */
  go(delta: number): void;
  /** Subscribe to history moves (popstate). */
  onPop(listener: (state: unknown) => void): void;
  /** Run after the current task, to batch several closes into one move. */
  defer(fn: () => void): void;
  /** Run after about `ms`, for a move that never lands. */
  later(fn: () => void, ms: number): void;
  /** Tell the phone shell how many layers are open; absent in a browser. */
  notify?(count: number): void;
}

interface Layer {
  close: () => void;
}

/** How many layers were open when this entry was made. */
export function depthOf(state: unknown): number {
  const n = (state as { swBack?: unknown } | null)?.swBack;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0;
}

export interface BackStack {
  /**
   * A layer opened. `close` is called if Back takes it. Returns `release`,
   * to call when the layer closes for any other reason (safe to call after
   * Back took it, and more than once).
   */
  open(close: () => void): () => void;
  /** Layers open now. */
  size(): number;
  /** Start listening (idempotent). Call once on load, so entries a reload left behind are rewound. */
  start(): void;
  /**
   * The page is about to be replaced. From here on closing a layer moves
   * nothing in history, and `navigate` runs once a move already under way has
   * landed (at once when there is none).
   */
  leave(navigate: () => void): void;
}

/** How long `leave` waits for a move that never reports back. */
const LAND_MS = 300;

export function createBackStack(host: BackHost): BackStack {
  const stack: Layer[] = [];
  let pending = 0;
  let started = false;
  let leaving = false;
  /** Moves asked for that have not landed yet. */
  let moving = 0;
  let waiting: (() => void) | null = null;

  const move = (delta: number) => {
    moving += 1;
    host.go(delta);
  };

  /** Run what `leave` is holding, once. */
  const depart = () => {
    const navigate = waiting;
    waiting = null;
    navigate?.();
  };

  const notify = () => host.notify?.(stack.length);

  /** After a history move: close from the top until the stack matches the entry. */
  const reconcile = (state: unknown) => {
    moving = Math.max(0, moving - 1);
    if (leaving) {
      if (moving === 0) depart();
      return;
    }
    const depth = depthOf(state);
    if (depth > stack.length) {
      // Forward into an entry whose layer is gone: step straight back out of it.
      move(stack.length - depth);
      return;
    }
    while (stack.length > depth) {
      const layer = stack.pop()!;
      try {
        layer.close();
      } catch {
        // a closer that throws must not leave the rest open
      }
    }
    notify();
  };

  const start = () => {
    if (started) return;
    started = true;
    host.onPop(reconcile);
    // Entries left by a reload (the layers they stood for are gone): rewind to the page's own entry.
    const stale = depthOf(host.state());
    if (stale > 0) move(-stale);
    notify();
  };

  const flush = () => {
    const n = pending;
    pending = 0;
    if (n > 0 && !leaving) move(-n);
  };

  return {
    open(close) {
      start();
      const layer: Layer = { close };
      stack.push(layer);
      const base = host.state();
      host.push({ ...(typeof base === "object" && base !== null ? base : {}), swBack: stack.length });
      notify();
      return () => {
        const at = stack.indexOf(layer);
        if (at < 0) return; // Back already took it
        stack.splice(at, 1);
        notify();
        // One entry fewer, whichever layer it was. Several closes in one go
        // (leaving a tab closes its sheets) become a single move.
        pending += 1;
        if (pending === 1) host.defer(flush);
      };
    },
    size: () => stack.length,
    start,
    leave(navigate) {
      leaving = true;
      waiting = navigate;
      if (moving === 0) depart();
      else host.later(depart, LAND_MS);
    },
  };
}

let shared: BackStack | null = null;

/** The page's own stack, on `window.history`; null where there is no window. */
export function backStack(notify?: (count: number) => void): BackStack | null {
  if (typeof window === "undefined") return null;
  shared ??= createBackStack({
    state: () => window.history.state as unknown,
    // No URL: the address stays as it is. Next.js keeps its own keys in the state it is given.
    push: (state) => window.history.pushState(state, ""),
    go: (delta) => window.history.go(delta),
    onPop: (listener) => window.addEventListener("popstate", (e) => listener(e.state as unknown)),
    defer: (fn) => queueMicrotask(fn),
    later: (fn, ms) => void window.setTimeout(fn, ms),
    ...(notify ? { notify } : {}),
  });
  return shared;
}

/** Load another page in place of this one. Use this, not `location.href`, wherever layers may be open. */
export function leavePage(url: string): void {
  const go = () => {
    window.location.href = url;
  };
  if (shared) shared.leave(go);
  else go();
}
