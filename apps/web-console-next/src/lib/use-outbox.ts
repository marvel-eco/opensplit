"use client";

import * as React from "react";
import { dropItem, loadOutbox, retryDelay, sendFailure, storeItem, type OutboxItem } from "@/lib/outbox";

export interface LiveItem extends OutboxItem {
  /** Added since this page opened, so the balances on screen don't have it yet. */
  fresh: boolean;
  /** Saved and read back. It stays while another save holds the balances still, because they don't have it either. */
  settled?: boolean;
}

/** Settled items go once nothing holds the balances still any more. */
const tidy = (list: readonly LiveItem[]): readonly LiveItem[] =>
  list.some((i) => i.fresh && !i.settled && i.state !== "refused") ? list : list.filter((i) => !i.settled);

export interface OutboxActions {
  /**
   * Send what is left of an item. `saved` is called once the server has the
   * expense itself; its photo link and its repeat may still follow.
   */
  send: (item: OutboxItem, saved: (as: NonNullable<OutboxItem["savedAs"]>) => void) => Promise<void>;
  /** Read the lists and balances again; the waiting row stays laid over them until this is done. */
  refresh: () => Promise<void>;
  /** A send failed: the words to show for it. */
  explain: (err: unknown) => string;
  onStopped: (item: OutboxItem, how: "waiting" | "refused") => void;
  onSaved: (item: OutboxItem) => void;
}

/** Keeps the splits that are still saving, and sends them until the server has them. */
export function useOutbox(userId: string | null, actions: OutboxActions) {
  const [items, setItems] = React.useState<readonly LiveItem[]>([]);
  /** Ids the server took a moment ago, for the tick. */
  const [justSaved, setJustSaved] = React.useState<ReadonlySet<string>>(new Set());
  const now = React.useRef<readonly LiveItem[]>([]);
  const busy = React.useRef(new Set<string>());
  const act = React.useRef(actions);
  act.current = actions;

  const change = React.useCallback((fn: (list: readonly LiveItem[]) => readonly LiveItem[]) => {
    now.current = tidy(fn(now.current));
    setItems(now.current);
  }, []);

  const patch = React.useCallback(
    (id: string, p: Partial<OutboxItem>) => {
      change((list) => list.map((i) => (i.id === id ? { ...i, ...p } : i)));
      const item = now.current.find((i) => i.id === id);
      if (item && userId) storeItem(userId, item);
    },
    [change, userId],
  );

  const drop = React.useCallback(
    (id: string) => {
      if (userId) dropItem(userId, id);
      change((list) => list.filter((i) => i.id !== id));
    },
    [change, userId],
  );

  const run = React.useCallback(
    async (id: string) => {
      const item = now.current.find((i) => i.id === id);
      if (!item || busy.current.has(id)) return;
      busy.current.add(id);
      if (item.state !== "saving") patch(id, { state: "saving", reason: "" });
      let refreshed: Promise<void> | null = null;
      const saved = (as: NonNullable<OutboxItem["savedAs"]>) => {
        patch(id, { savedAs: as });
        setJustSaved((s) => new Set(s).add(id));
        setTimeout(() => setJustSaved((s) => new Set([...s].filter((x) => x !== id))), 5000);
        act.current.onSaved(item);
        refreshed = act.current.refresh().catch(() => undefined);
      };
      try {
        await act.current.send(item, saved);
        if (userId) dropItem(userId, id); // the server has all of it
        await (refreshed ?? act.current.refresh().catch(() => undefined));
        change((list) => list.map((i) => (i.id === id ? { ...i, settled: true } : i)));
      } catch (err) {
        const how = sendFailure(err) === "retry" ? "waiting" : "refused";
        patch(id, { state: how, reason: act.current.explain(err), tries: (now.current.find((i) => i.id === id)?.tries ?? 0) + 1 });
        const left = now.current.find((i) => i.id === id);
        if (left) act.current.onStopped(left, how);
        // The expense is in; only its photo link or repeat was refused. There is nothing to try again.
        if (how === "refused" && left?.savedAs) drop(id);
      } finally {
        busy.current.delete(id);
      }
    },
    [patch, drop, change, userId],
  );

  /** Write it down, put it on screen and send it. Call before the window closes. */
  const add = React.useCallback(
    (item: OutboxItem) => {
      if (userId) storeItem(userId, item);
      change((list) => [...list, { ...item, fresh: true }]);
      void run(item.id);
    },
    [change, run, userId],
  );

  // What a reload or a closed tab left behind.
  React.useEffect(() => {
    if (!userId) return;
    const left = loadOutbox(userId).filter((i) => !now.current.some((x) => x.id === i.id));
    if (left.length === 0) return;
    change((list) => [...left.map((i) => ({ ...i, fresh: false })), ...list]);
    for (const i of left) if (i.state === "saving") void run(i.id);
  }, [userId, change, run]);

  // Waiting ones go again by themselves: after a while, and as soon as the connection or the page is back.
  const waiting = items.filter((i) => i.state === "waiting");
  const waitKey = waiting.map((i) => `${i.id}:${i.tries}`).join();
  React.useEffect(() => {
    const list = now.current.filter((i) => i.state === "waiting");
    if (list.length === 0) return;
    const timers = list.map((i) => setTimeout(() => void run(i.id), retryDelay(i.tries)));
    const all = () => {
      if (document.visibilityState === "visible") for (const i of now.current) if (i.state === "waiting") void run(i.id);
    };
    window.addEventListener("online", all);
    document.addEventListener("visibilitychange", all);
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener("online", all);
      document.removeEventListener("visibilitychange", all);
    };
  }, [waitKey, run]);

  return { items, justSaved, add, retry: run, discard: drop };
}

/**
 * Server answers that stand still while `hold` is on. The saves on their way
 * are added to what was known before them; an answer that comes in meanwhile
 * may or may not have them already, so it waits its turn.
 */
export function useHeld<T>(values: ReadonlyMap<string, T | null | undefined>, hold: boolean): Map<string, { value: T | null; held: boolean }> {
  const kept = React.useRef(new Map<string, T>());
  if (!hold) {
    kept.current = new Map();
    for (const [k, v] of values) if (v) kept.current.set(k, v);
  }
  const out = new Map<string, { value: T | null; held: boolean }>();
  for (const [k, v] of values) {
    const old = kept.current.get(k);
    out.set(k, hold && old ? { value: old, held: true } : { value: v ?? null, held: false });
  }
  return out;
}
