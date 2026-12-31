import type { CreateSplitExpenseRequest, RecurringCadence, SplitExpense } from "@saas/contracts/splits";
import { computeExpenseSplit } from "@saas/contracts/splits-math";

/**
 * The splits this browser is still saving (SV-2). A split is written here
 * before the Add expense window closes and leaves once the server has all of
 * it, so a reload or a lost connection can't lose it. It carries its own
 * expense id, so however often it is sent, the server saves it once.
 */
export interface OutboxItem {
  /** The expense's id, made here. Also the key of every request for it. */
  id: string;
  orgId: string;
  payload: CreateSplitExpenseRequest;
  /** The saved bill whose photo belongs to it. */
  billId: string | null;
  recurring: { cadence: RecurringCadence; nextRunDate: string } | null;
  /** `saving`: on its way. `waiting`: will be sent again by itself. `refused`: the server said no; only you can change that. */
  state: "saving" | "waiting" | "refused";
  /** Why it waits or was refused. */
  reason: string;
  /** Times it was sent without an answer. */
  tries: number;
  createdAt: string;
  /** Set once the server has the expense and only its photo link or its repeat is left. */
  savedAs?: { expenseId: string; groupId: string | null };
}

const PREFIX = "opensplit.outbox.";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
const browserStore = (): Store | null => {
  try {
    return window.localStorage;
  } catch {
    return null; // storage blocked: the outbox lasts as long as the page
  }
};

const isItem = (v: unknown): v is OutboxItem => {
  const i = v as Partial<OutboxItem> | null;
  return !!i && typeof i.id === "string" && typeof i.orgId === "string" && !!i.payload && typeof i.payload.amountCents === "number" && Array.isArray(i.payload.participants);
};

/** What was still waiting when this browser last had SplitEco open, oldest first. Everything but a refusal starts over. */
export function loadOutbox(userId: string, store: Store | null = browserStore()): OutboxItem[] {
  const items: OutboxItem[] = [];
  try {
    for (let i = 0; i < (store?.length ?? 0); i++) {
      const key = store!.key(i);
      if (!key?.startsWith(`${PREFIX}${userId}.`)) continue;
      try {
        const v = JSON.parse(store!.getItem(key) ?? "null") as unknown;
        if (isItem(v)) items.push(v.state === "refused" ? v : { ...v, state: "saving", reason: "", tries: 0 });
      } catch {
        // not ours, or cut short: leave it
      }
    }
  } catch {
    // storage blocked
  }
  return items.sort((x, y) => x.createdAt.localeCompare(y.createdAt));
}

/** One entry per split, so two open tabs never write over each other. */
export function storeItem(userId: string, item: OutboxItem, store: Store | null = browserStore()): void {
  try {
    store?.setItem(`${PREFIX}${userId}.${item.id}`, JSON.stringify(item));
  } catch {
    // full or blocked: it still goes out from memory
  }
}

export function dropItem(userId: string, id: string, store: Store | null = browserStore()): void {
  try {
    store?.removeItem(`${PREFIX}${userId}.${id}`);
  } catch {
    // blocked
  }
}

/** An expense id of the server's own form. */
export function newExpenseId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(12));
  return `exp_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Nobody else pays or shares: spending of your own, which goes to your Personal space. */
export function isSolo(p: CreateSplitExpenseRequest, me: string): boolean {
  const payers = p.payers?.length ? p.payers.map((x) => x.userId) : [p.paidByUserId ?? me];
  return [...payers, ...p.participants.map((x) => x.userId)].every((id) => id === me);
}

/** What a failed send means: try again by itself, or stop and say why. */
export function sendFailure(err: unknown): "retry" | "refused" {
  const e = err as { status?: unknown; code?: unknown } | null;
  const status = typeof e?.status === "number" ? e.status : 0;
  if (status < 400 || status >= 500) return "retry"; // no answer, or the server's own trouble
  if (status === 401 || status === 408 || status === 425 || status === 429) return "retry";
  if (status === 409 && e?.code === "idempotency_conflict") return "retry"; // the first copy is still being saved
  return "refused";
}

/** Milliseconds before the next try: 2 s, then longer and longer, at most 2 minutes. */
export const retryDelay = (tries: number): number => Math.min(2000 * 2 ** Math.max(0, tries - 1), 120_000);

/** The row a waiting split shows. The shares are the ones the server will work out. */
export function outboxRow(item: OutboxItem, me: string): SplitExpense {
  const p = item.payload;
  const open = p.status === "open";
  const split = computeExpenseSplit(p.amountCents, p.splitMethod, p.participants, p.payers, p.paidByUserId ?? me, { allowPartial: open });
  return {
    id: item.id,
    orgId: item.orgId,
    groupId: p.groupId ?? null,
    description: p.description,
    category: p.category ?? "general",
    currency: p.currency ?? "USD",
    amountCents: p.amountCents,
    splitMethod: p.splitMethod,
    paidByUserId: split.ok ? split.primaryPayerUserId : (p.paidByUserId ?? me),
    expenseDate: p.expenseDate ?? item.createdAt.slice(0, 10),
    notes: p.notes ?? null,
    receiptUrl: p.receiptUrl ?? null,
    recurringRuleId: null,
    eventId: p.eventId ?? null,
    status: open ? "open" : "finalized",
    draftState: open ? (p.draftState ?? null) : null,
    createdBy: me,
    deletedAt: null,
    createdAt: item.createdAt,
    updatedAt: item.createdAt,
    payers: split.ok ? split.payers : [{ userId: p.paidByUserId ?? me, paidCents: p.amountCents }],
    shares: split.ok ? split.shares : p.participants.map((x) => ({ userId: x.userId, owedCents: 0, shareInput: null })),
  };
}

/** Waiting rows laid over the server's list, newest first; one the server already has is left out. */
export function withWaiting(list: readonly SplitExpense[], rows: readonly SplitExpense[], belongs: (e: SplitExpense) => boolean): SplitExpense[] {
  const have = new Set(list.map((e) => e.id));
  const extra = rows.filter((r) => !have.has(r.id) && belongs(r));
  return extra.length === 0 ? (list as SplitExpense[]) : [...extra].reverse().concat(list);
}
