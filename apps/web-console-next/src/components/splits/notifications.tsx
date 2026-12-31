"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  BellRing,
  ChartPie,
    HandCoins,
  Hourglass,
  MessageCircle,
  Pencil,
  ReceiptText,
  Trash2,
  UserPlus,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { BackIcon, ROUND_BTN, SwitchKnob } from "./kit";

export type NotificationType =
  | "expense_added"
  | "expense_updated"
  | "expense_deleted"
  | "comment_added"
  | "payment_recorded"
  | "reminder"
  | "member_added"
  | "bill_expiring"
  | "monthly_summary";

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  groupId: string | null;
  groupName: string | null;
  expenseId: string | null;
  settlementId: string | null;
  actorUserId?: string | null;
  createdAt: string;
  readAt: string | null;
}

export type NotificationPrefs = Record<NotificationType, boolean>;

const EASE = [0.2, 0.8, 0.2, 1] as const;

const META: Record<NotificationType, { Icon: typeof Bell; color: string; label: string; hint: string }> = {
  expense_added: { Icon: ReceiptText, color: "#3b6fb6", label: "New expenses", hint: "Someone adds an expense you're part of" },
  expense_updated: { Icon: Pencil, color: "#0a6fa3", label: "Edited expenses", hint: "An expense you're in is changed" },
  expense_deleted: { Icon: Trash2, color: "#767676", label: "Deleted expenses", hint: "An expense you're in is removed" },
  comment_added: { Icon: MessageCircle, color: "#6d5bd0", label: "Comments", hint: "New comments on expenses and payments" },
  payment_recorded: { Icon: HandCoins, color: "#f59e0b", label: "Payments", hint: "Someone records a payment with you" },
  reminder: { Icon: BellRing, color: "#b3261e", label: "Reminders", hint: "A friend reminds you to settle up" },
  member_added: { Icon: UserPlus, color: "#ec4899", label: "Added to a group", hint: "You're added to a new group" },
  bill_expiring: { Icon: Hourglass, color: "#b7791f", label: "Expiring bills", hint: "An unsplit bill is a week from being deleted" },
  monthly_summary: { Icon: ChartPie, color: "#0f766e", label: "Monthly summary", hint: "What you spent last month, on the 1st" },
};
export const NOTIFICATION_TYPES = Object.keys(META) as NotificationType[];

function when(iso: string): string {
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d`;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** The bell in the header, with a count when something is unread. */
export function NotificationBell({ unread, onClick, className }: { unread: number; onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className={cn("relative", className)}>
      <Bell className="h-6 w-6" />
      <AnimatePresence>
        {unread > 0 && (
          <motion.span
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            exit={{ scale: 0 }}
            transition={{ type: "spring", stiffness: 500, damping: 22 }}
            className="sw-badge absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-[var(--sw-bg)] bg-[#e5484d] px-1 text-[11px] font-bold leading-none text-white"
          >
            {unread > 99 ? "99+" : unread}
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
}

/** The inbox: today and earlier, unread dot, tap to open what it's about. */
export function NotificationsPage({
  open,
  items,
  loading,
  unread,
  onBack,
  onOpen,
  onMarkAll,
  onSettings,
  onDismiss,
  onClearRead,
}: {
  open: boolean;
  items: AppNotification[];
  loading: boolean;
  unread: number;
  onBack: () => void;
  onOpen: (n: AppNotification) => void;
  onMarkAll: () => void;
  onSettings: () => void;
  /** Swiped away: remove this one. */
  onDismiss: (id: string) => void;
  /** Remove every notification you've already read. */
  onClearRead: () => void;
}) {
  const readCount = items.filter((n) => n.readAt).length;
  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);
  const today = items.filter((n) => new Date(n.createdAt) >= startToday);
  const earlier = items.filter((n) => new Date(n.createdAt) < startToday);

  const row = (n: AppNotification, i: number) => {
    const m = META[n.type] ?? META.expense_added;
    return (
      <motion.li
        key={n.id}
        layout
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, height: 0, transition: { duration: 0.2 } }}
        transition={{ duration: 0.25, delay: Math.min(i, 8) * 0.03, ease: EASE }}
        className="relative overflow-hidden"
      >
        {/* Behind the row: what a swipe does. */}
        <span className="absolute inset-0 flex items-center justify-between bg-[var(--sw-neg)] px-5 text-[14px] font-bold text-[var(--sw-bg)]" aria-hidden>
          <span className="flex items-center gap-1.5"><Trash2 className="h-4 w-4" /> Clear</span>
          <span className="flex items-center gap-1.5">Clear <Trash2 className="h-4 w-4" /></span>
        </span>
        <motion.div
          drag="x"
          dragDirectionLock
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.6}
          onDragEnd={(_, info) => {
            if (Math.abs(info.offset.x) > 96 || Math.abs(info.velocity.x) > 600) onDismiss(n.id);
          }}
          className="relative bg-[var(--sw-bg)]"
        >
          <button
            type="button"
            onClick={() => onOpen(n)}
            className={cn(
              "flex w-full items-start gap-3 px-4 py-3 text-left active:bg-[var(--sw-bg-2)]",
              !n.readAt && "bg-[color-mix(in_srgb,var(--sw-mark)_7%,var(--sw-bg))]",
            )}
          >
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--sw-bg-3)] text-[var(--sw-fg)]" data-tint={m.color}>
              <m.Icon className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className={cn("block text-[15px] leading-snug", !n.readAt && "font-bold")}>{n.title}</span>
              {n.body && <span className="mt-0.5 block text-[13px] text-[var(--sw-muted)]">{n.body}</span>}
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1.5 pt-0.5">
              <span className="text-[12px] text-[var(--sw-muted)]">{when(n.createdAt)}</span>
              {!n.readAt && <span className="h-2.5 w-2.5 rounded-full bg-[var(--sw-mark)]" aria-label="Unread" />}
            </span>
          </button>
        </motion.div>
      </motion.li>
    );
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ duration: 0.28, ease: EASE }}
          className="fixed inset-0 z-[60] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
          role="dialog"
          aria-label="Notifications"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,calc(env(safe-area-inset-top)_+_4px))]">
            <button type="button" aria-label="Back" onClick={onBack} className={ROUND_BTN}>
              <BackIcon />
            </button>
            <h2 className="flex-1 text-[20px] font-bold">Notifications</h2>
            {unread > 0 ? (
              <button type="button" onClick={onMarkAll} className="px-2 text-[15px] font-bold text-[var(--sw-fg)]">
                Mark all read
              </button>
            ) : (
              readCount > 0 && (
                <button type="button" onClick={onClearRead} className="px-2 text-[15px] font-bold text-[var(--sw-fg)]">
                  Clear all
                </button>
              )
            )}
          </header>
          <div className="mx-auto w-full max-w-[640px] min-h-0 flex-1 overflow-y-auto pb-[calc(env(safe-area-inset-bottom)+24px)]">
            {loading && items.length === 0 ? (
              <ul aria-busy="true">
                {[0, 1, 2, 3].map((i) => (
                  <li key={i} className="flex animate-pulse gap-3 px-4 py-3">
                    <span className="h-10 w-10 rounded-full bg-[var(--sw-bg-3)]" />
                    <span className="flex-1 space-y-2 pt-1">
                      <span className="block h-3.5 w-3/4 rounded bg-[var(--sw-bg-3)]" />
                      <span className="block h-3 w-1/2 rounded bg-[var(--sw-bg-2)]" />
                    </span>
                  </li>
                ))}
              </ul>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center px-8 pt-24 text-center">
                <motion.span
                  initial={{ rotate: -20, scale: 0.6 }}
                  animate={{ rotate: [0, -12, 12, -6, 0], scale: 1 }}
                  transition={{ duration: 0.8 }}
                  className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--sw-bg-2)]"
                >
                  <Bell className="h-8 w-8 text-[var(--sw-muted)]" />
                </motion.span>
                <p className="mt-4 text-[17px] font-bold">You&rsquo;re all caught up</p>
                <p className="mt-1 text-[15px] text-[var(--sw-muted)]">New expenses, payments, comments and reminders show up here.</p>
              </div>
            ) : (
              <>
                {today.length > 0 && (
                  <>
                    <p className="px-4 pb-1 pt-4 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">Today</p>
                    <ul>
                      <AnimatePresence initial={false}>{today.map(row)}</AnimatePresence>
                    </ul>
                  </>
                )}
                {earlier.length > 0 && (
                  <>
                    <p className="px-4 pb-1 pt-4 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">Earlier</p>
                    <ul>
                      <AnimatePresence initial={false}>{earlier.map((n, i) => row(n, i + today.length))}</AnimatePresence>
                    </ul>
                  </>
                )}
              </>
            )}
            {items.length > 0 && (
              <p className="px-4 pt-4 text-center text-[12px] text-[var(--sw-muted)]">Swipe a notification sideways to clear it.</p>
            )}
            <div className="px-4 pt-6 text-center">
              <button type="button" onClick={onSettings} className="text-[15px] font-bold text-[var(--sw-fg)]">
                Notification settings
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Account → Notifications: one switch per kind. */
export function NotificationSettings({
  prefs,
  loading,
  onChange,
}: {
  prefs: NotificationPrefs | null;
  loading: boolean;
  onChange: (type: NotificationType, on: boolean) => void;
}) {
  return (
    <div className="space-y-4">
      <p className="text-[15px] text-[var(--sw-muted)]">Choose what shows up in your notifications. You can change this any time.</p>
      <div className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
        {NOTIFICATION_TYPES.map((t) => {
          const m = META[t];
          const on = prefs ? prefs[t] !== false : true;
          return (
            <button
              key={t}
              type="button"
              role="switch"
              aria-checked={on}
              disabled={loading || !prefs}
              onClick={() => onChange(t, !on)}
              className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-left last:border-0"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--sw-bg-3)] text-[var(--sw-fg)]" data-tint={m.color}>
                <m.Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[17px]">{m.label}</span>
                <span className="block text-[13px] text-[var(--sw-muted)]">{m.hint}</span>
              </span>
              <SwitchKnob on={on} disabled={loading || !prefs} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
