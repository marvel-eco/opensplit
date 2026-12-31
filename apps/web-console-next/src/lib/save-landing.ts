import type { SplitExpense } from "@saas/contracts/splits";
import { bothIn } from "@/lib/person-page";

/** Where the Add expense window goes when you save (SV-2). */
export type Landing = { page: "group"; id: string } | { page: "friend"; id: string } | { page: "all" } | null;

export interface Showing {
  tab: string;
  groupId: string | null;
  friendId: string | null;
  /** An event's page is open over the group. */
  eventId: string | null;
  /** Something else covers the lists, such as Insights. */
  covered: boolean;
}

/**
 * Null when the page behind already lists the split. Otherwise the page it
 * belongs to: its group, the one other person on it, or All expenses when
 * several people share it without a group.
 */
export function landing(e: SplitExpense, me: string, showing: Showing, canOpenFriend: (id: string) => boolean): Landing {
  if (!showing.covered) {
    if (showing.eventId) {
      if (e.eventId === showing.eventId) return null;
    } else if (showing.tab === "all") return null;
    else if (showing.tab === "group" && showing.groupId === e.groupId) return null;
    else if (showing.tab === "friend" && showing.friendId && bothIn(e, me, showing.friendId)) return null;
  }
  if (e.groupId) return { page: "group", id: e.groupId };
  const others = [...new Set([...e.payers, ...e.shares].map((x) => x.userId))].filter((id) => id !== me);
  return others.length === 1 && canOpenFriend(others[0]!) ? { page: "friend", id: others[0]! } : { page: "all" };
}
