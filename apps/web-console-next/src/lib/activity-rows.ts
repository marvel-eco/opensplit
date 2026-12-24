import type { SplitActivityItem, SplitExpenseCategory } from "@saas/contracts/splits";

/** What an activity row shows (OL-18): a name, a quiet line under it, and the money with its meaning in words. */
export interface ActivityRow {
  icon: { kind: "expense"; category: SplitExpenseCategory } | { kind: "payment" } | { kind: "comment" };
  title: string;
  subtitle: string;
  /** Whose small picture stands before the line: someone else who added or commented. */
  person: { id: string; name: string } | null;
  /** `label` says what the money means to you; null when it is neither owed nor paid by you. */
  money: { label: string | null; cents: number; currency: string; tone: "get" | "owe" | "plain" | "quiet" } | null;
}

export interface ActivityContext {
  me: string;
  /** Every name you go by in your groups: an old response names a payer only by name. */
  myNames: ReadonlySet<string>;
  /** Someone's real name by id, when known here. */
  nameOf: (userId: string) => string | undefined;
  /** The expense when it is loaded: what a row had to go by before OL-18's fields. */
  expense?: { title: string; category: SplitExpenseCategory; myNetCents: number } | undefined;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || "Someone";

/** True when the response is from a server without OL-18's fields, so a row still needs its expense loaded. */
export function needsExpense(item: SplitActivityItem): boolean {
  return item.kind !== "settlement" && item.expenseTitle === undefined;
}

export function activityRow(item: SplitActivityItem, ctx: ActivityContext): ActivityRow {
  const who = (id: string, name: string) => (id === ctx.me ? "You" : firstName(ctx.nameOf(id) ?? name));

  if (item.kind === "settlement") return paymentRow(item, ctx, who);

  const mine = item.actorUserId === ctx.me;
  const actor = who(item.actorUserId, item.actorName);
  const person = mine ? null : { id: item.actorUserId, name: ctx.nameOf(item.actorUserId) ?? item.actorName };
  const title = item.expenseTitle ?? ctx.expense?.title;

  if (item.kind === "comment") {
    // No money: the expense has its own row, and saying it again reads as a second debt.
    return { icon: { kind: "comment" }, title: title ?? "Comment", subtitle: `${actor}: ${item.subtitle}`, person, money: null };
  }

  const net = item.myNetCents ?? ctx.expense?.myNetCents ?? 0;
  const currency = item.currency ?? "";
  return {
    icon: { kind: "expense", category: item.category ?? ctx.expense?.category ?? "general" },
    // Before OL-18 the name was only inside the sentence: `Ben Shaw added "Groceries"`.
    title: title ?? /added "([\s\S]*)"$/.exec(item.title)?.[1] ?? item.title,
    subtitle: item.groupName ? `${actor} added · ${item.groupName}` : `${actor} added`,
    person,
    money:
      net > 0
        ? { label: "you get back", cents: net, currency, tone: "get" }
        : net < 0
          ? { label: "you owe", cents: -net, currency, tone: "owe" }
          : item.amountCents === null
            ? null
            : { label: null, cents: item.amountCents, currency, tone: "quiet" },
  };
}

function paymentRow(item: SplitActivityItem, ctx: ActivityContext, who: (id: string, name: string) => string): ActivityRow {
  // An old response has only the sentence, "Ben Shaw paid Alex Roy", led by the
  // payer's name; its actorUserId is whoever recorded it, so it can't say who paid.
  const byName = (name: string) => (ctx.myNames.has(name) ? "You" : firstName(name));
  const sentence = `${item.actorName} paid `;
  const from = item.fromUserId ? who(item.fromUserId, item.fromName ?? item.actorName) : byName(item.actorName);
  const to = item.toUserId
    ? who(item.toUserId, item.toName ?? "")
    : item.title.startsWith(sentence)
      ? byName(item.title.slice(sentence.length))
      : "Someone";
  const label = from === "You" ? "you paid" : to === "You" ? "you received" : null;
  return {
    icon: { kind: "payment" },
    title: `${from} paid ${to === "You" ? "you" : to}`,
    subtitle: item.groupName ?? "Payment",
    person: null,
    money:
      item.amountCents === null || !item.currency
        ? null
        : { label, cents: item.amountCents, currency: item.currency, tone: label ? "plain" : "quiet" },
  };
}

/** "Today", "Yesterday", then "21 Dec", with the year once it isn't this one. */
export function activityDay(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(now) - start(d)) / 864e5);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: d.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}
