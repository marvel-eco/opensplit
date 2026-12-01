"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, UserMinus } from "lucide-react";
import type { FriendSummary } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import { PatternAvatar, ROUND_BTN } from "./kit";

const EASE = [0.2, 0.8, 0.2, 1] as const;
const LABEL = "px-4 pb-2 pt-6 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";
const ROW = "flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-left";

/** Why a friend can't be removed yet, or null when they can. Mirrors the server's guard. */
export function friendRemovalBlock(friend: FriendSummary): string | null {
  const first = friend.displayName.split(/\s+/)[0] || friend.displayName;
  const n = friend.sharedGroupIds.length;
  if (n > 0) return `You share ${n} group${n === 1 ? "" : "s"} with ${first}`;
  if (friend.netBalances.some((b) => b.amountCents !== 0)) return `Settle up with ${first} first`;
  return null;
}

/** Friend settings, as in Splitwise: who they are, the groups you share, and removing them. */
export function FriendSettingsSheet({
  friend,
  groups,
  groupIcon,
  onClose,
  onOpenGroup,
  onRemove,
}: {
  friend: FriendSummary | null;
  /** The groups you share with this friend. */
  groups: Array<{ id: string; name: string; type: string }>;
  groupIcon: (g: { id: string; type: string }) => React.ReactNode;
  onClose: () => void;
  onOpenGroup: (groupId: string) => void;
  onRemove: (friend: FriendSummary) => void;
}) {
  const block = friend ? friendRemovalBlock(friend) : null;
  return (
    <AnimatePresence>
      {friend && (
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ duration: 0.28, ease: EASE }}
          className="fixed inset-0 z-[70] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
          role="dialog"
          aria-label="Friend settings"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
            <button type="button" aria-label="Back" onClick={onClose} className={ROUND_BTN}>
              <ChevronLeft className="h-6 w-6" />
            </button>
            <h2 className="flex-1 text-[20px] font-bold">Friend settings</h2>
          </header>

          <div className="mx-auto w-full max-w-[560px] min-h-0 flex-1 overflow-y-auto pb-[calc(env(safe-area-inset-bottom)+32px)]">
            <div className={cn(ROW, "py-4")}>
              <PatternAvatar seed={friend.userId} color={friend.avatarColor} size={56} />
              <div className="min-w-0">
                <p className="truncate text-[20px] font-bold">{friend.displayName}</p>
                {friend.email && <p className="truncate text-[15px] text-[var(--sw-muted)]">{friend.email}</p>}
              </div>
            </div>

            <p className={LABEL}>Shared groups</p>
            <div className="border-t border-[var(--sw-line)]">
              {groups.length === 0 ? (
                <p className="border-b border-[var(--sw-line)] px-4 py-3 text-[15px] text-[var(--sw-muted)]">
                  You don&rsquo;t share any groups.
                </p>
              ) : (
                groups.map((g) => (
                  <button key={g.id} type="button" className={ROW} onClick={() => onOpenGroup(g.id)}>
                    {groupIcon(g)}
                    <span className="min-w-0 flex-1 truncate text-[17px]">{g.name}</span>
                    <ChevronRight className="h-5 w-5 text-[var(--sw-muted)]" />
                  </button>
                ))
              )}
            </div>

            <p className={LABEL}>Manage relationship</p>
            <div className="border-t border-[var(--sw-line)]">
              <button
                type="button"
                disabled={!!block}
                onClick={() => onRemove(friend)}
                className={cn(ROW, block ? "cursor-not-allowed" : "text-[var(--sw-err-fg)]")}
              >
                <UserMinus className={cn("h-6 w-6", block && "opacity-40")} />
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-[17px]", block && "opacity-40")}>Remove from friends list</span>
                  <span className="block text-[13px] text-[var(--sw-muted)]">
                    {block ?? "Past expenses stay. They just leave your friends list."}
                  </span>
                </span>
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
