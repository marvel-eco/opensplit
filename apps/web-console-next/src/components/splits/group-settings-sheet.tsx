"use client";

import type { BindSplitPersonPhoneResponse } from "@saas/contracts/splits";
import { UnjoinedPersonRow, type FriendOption } from "./unjoined-person-row";
import { GroupTypeArt } from "./group-type-art";
import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CalendarClock, Check, ChevronLeft, ChevronRight, LogOut, Trash2 } from "lucide-react";
import type { SplitGroup, SplitGroupType, UpdateSplitGroupRequest } from "@saas/contracts/splits";
import { CURRENCIES } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import { SwAvatar } from "./sw-ui";
import { NotJoinedPill } from "./not-joined-pill";
import { ROUND_BTN, SwitchKnob } from "./kit";

const TYPES: Array<{ id: SplitGroupType; label: string }> = [
  { id: "trip", label: "Trip" },
  { id: "home", label: "Home" },
  { id: "couple", label: "Couple" },
  { id: "other", label: "Other" },
];

const EASE = [0.2, 0.8, 0.2, 1] as const;
const LABEL = "px-1 pb-2 pt-6 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";
const CARD = "overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]";

/** Group settings as a full page: name and type, members, currency and debts, and the danger zone. */
export function GroupSettingsSheet({
  group,
  onClose,
  onSave,
  onDelete,
  onLeave,
  onInvitePerson,
  friends = [],
  onLinkFriend,
  onBindPhone,
  actions = [],
  settleBy = null,
  onSettleBy,
}: {
  group: SplitGroup | null;
  onClose: () => void;
  onSave: (groupId: string, body: UpdateSplitGroupRequest) => Promise<void>;
  onDelete: (groupId: string) => Promise<void>;
  onLeave: (groupId: string) => Promise<void>;
  /** Share the personal invite for someone who hasn't joined. */
  onInvitePerson: (groupId: string, userId: string, name: string) => Promise<void>;
  /** PS-9: friends with an account a not-joined person can be matched to. */
  friends?: FriendOption[];
  onLinkFriend?: (groupId: string, personId: string, friendUserId: string) => Promise<void>;
  onBindPhone?: (groupId: string, personId: string, phone: string) => Promise<BindSplitPersonPhoneResponse>;
  /** The group page's quick actions, repeated here. Each closes settings first. */
  actions?: Array<{ id: string; label: string; icon: React.ReactNode; color?: string; detail?: string; onClick: () => void }>;
  /** "Settle up by" date for this group (local only), and its setter. */
  settleBy?: string | null;
  onSettleBy?: (date: string | null) => void;
}) {
  const [name, setName] = React.useState("");
  const [type, setType] = React.useState<SplitGroupType>("other");
  const [currency, setCurrency] = React.useState("USD");
  const [simplify, setSimplify] = React.useState(true);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!group) return;
    setName(group.name);
    setType(group.type);
    setCurrency(group.defaultCurrency);
    setSimplify(group.simplifyDebts);
    setConfirmDelete(false);
    setError(null);
  }, [group]);

  const dirty =
    !!group &&
    (name.trim() !== group.name || type !== group.type || currency !== group.defaultCurrency || simplify !== group.simplifyDebts);
  const ready = dirty && name.trim().length > 0 && !busy;

  const save = async () => {
    if (!group || !ready) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(group.id, { name: name.trim(), type, icon: type, defaultCurrency: currency, simplifyDebts: simplify });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!group) return;
    setBusy(true);
    try {
      await onDelete(group.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete");
    } finally {
      setBusy(false);
    }
  };

  const members = group?.members ?? [];
  const placeholders = members.filter((m) => m.userId.startsWith("frn_"));

  return (
    <AnimatePresence>
      {group && (
        <motion.form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ duration: 0.28, ease: EASE }}
          className="fixed inset-0 z-[70] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
          role="dialog"
          aria-label="Group settings"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
            <button type="button" aria-label="Back" onClick={onClose} className={ROUND_BTN}>
              <ChevronLeft className="h-6 w-6" />
            </button>
            <h2 className="flex-1 text-[20px] font-bold">Group settings</h2>
            <button type="submit" aria-label="Save" disabled={!ready} className={cn(ROUND_BTN, ready ? "text-[var(--sw-pos)]" : "opacity-40")}>
              {busy ? (
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
              ) : (
                <Check className="h-6 w-6" />
              )}
            </button>
          </header>

          <div className="mx-auto w-full max-w-[560px] min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+32px)] pt-6">
            {/* Identity */}
            <div className="flex flex-col items-center text-center">
              <motion.span
                key={type}
                initial={{ scale: 0.7, rotate: -10 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: "spring", stiffness: 420, damping: 18 }}
                className="flex"
                aria-hidden
              >
                <GroupTypeArt type={type} size={80} playing />
              </motion.span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label="Group name"
                placeholder="Group name"
                className="mt-4 w-full bg-transparent text-center text-[28px] font-bold outline-none placeholder:text-[var(--sw-muted)]"
              />
              <p className="text-[13px] text-[var(--sw-muted)]">
                {members.length} {members.length === 1 ? "person" : "people"}
              </p>
            </div>

            <div className="mt-6 grid grid-cols-4 gap-2">
              {TYPES.map((t) => {
                const on = t.id === type;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setType(t.id)}
                    aria-pressed={on}
                    className={cn(
                      "flex flex-col items-center gap-1 rounded-2xl border py-3 text-[13px]",
                      on ? "border-[var(--sw-accent)] bg-[var(--sw-tint)] font-bold text-[var(--sw-pos)]" : "border-transparent bg-[var(--sw-bg-2)]",
                    )}
                  >
                    <GroupTypeArt type={t.id} size={40} playing={on} />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Quick actions */}
            {(actions.length > 0 || onSettleBy) && (
              <>
                <p className={LABEL}>Group</p>
                <div className={CARD}>
                  {actions.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        onClose();
                        a.onClick();
                      }}
                      className="group flex w-full items-center gap-3 pl-3 text-left text-[17px] active:bg-[var(--sw-line)] md:hover:bg-[var(--sw-line)]"
                    >
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] text-white [&_svg]:h-5 [&_svg]:w-5"
                        style={{ background: a.color ?? "#8a5a00" }}
                      >
                        {a.icon}
                      </span>
                      <span className="flex min-w-0 flex-1 items-center gap-2 border-b border-[var(--sw-line)] py-3 pr-3 group-last:border-0">
                        <span className="flex-1 truncate">{a.label}</span>
                        {a.detail && <span className="text-[15px] text-[var(--sw-muted)]">{a.detail}</span>}
                        <ChevronRight className="h-5 w-5 text-[var(--sw-muted)]" />
                      </span>
                    </button>
                  ))}
                </div>
                {onSettleBy && (
                  <div className={cn(CARD, "mt-2")}>
                    <label className="flex items-center gap-3 py-3 pl-3 pr-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--sw-bg-3)] text-[var(--sw-fg)]">
                        <CalendarClock className="h-5 w-5" />
                      </span>
                      <span className="flex-1 text-[17px]">Settle up by</span>
                      <input
                        type="date"
                        value={settleBy ?? ""}
                        onChange={(e) => onSettleBy(e.target.value || null)}
                        aria-label="Settle up by"
                        className="bg-transparent text-right text-[15px] text-[var(--sw-pos)] outline-none"
                      />
                    </label>
                  </div>
                )}
              </>
            )}

            {/* Members */}
            <p className={LABEL}>Members</p>
            <div className={CARD}>
              {members.map((m) => {
                const placeholder = m.userId.startsWith("frn_");
                // PS-9: someone who hasn't joined can be matched to a friend or given a number.
                if (placeholder && onLinkFriend && onBindPhone) {
                  return (
                    <UnjoinedPersonRow
                      key={m.userId}
                      name={m.displayName}
                      avatarColor={m.avatarColor ?? "#8a5a00"}
                      friends={friends.filter((f) => !members.some((x) => x.userId === f.userId))}
                      onLinkFriend={(friendUserId) => onLinkFriend(group.id, m.userId, friendUserId)}
                      onBindPhone={(phone) => onBindPhone(group.id, m.userId, phone)}
                      onShareInvite={() => onInvitePerson(group.id, m.userId, m.displayName)}
                    />
                  );
                }
                return (
                  <div key={m.userId} className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-2.5 last:border-0">
                    <SwAvatar name={m.displayName} color={m.avatarColor ?? "#8a5a00"} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[17px]">
                        {m.displayName}
                        {placeholder && <NotJoinedPill />}
                      </span>
                      {placeholder && m.email && <span className="block text-[13px] text-[var(--sw-muted)]">{m.email}</span>}
                    </span>
                    {placeholder && (
                      <button
                        type="button"
                        onClick={() => void onInvitePerson(group.id, m.userId, m.displayName)}
                        className="rounded-full bg-[var(--sw-tint)] px-3 py-1.5 text-[13px] font-bold text-[var(--sw-pos)]"
                      >
                        Invite
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            {placeholders.length > 0 && (
              <p className="px-1 pt-2 text-[13px] text-[var(--sw-muted)]">
                People marked Not joined were added by name or imported. Match each to a friend, give them a number from your contacts (they join as that person when they sign up or verify it), or send their own invite link.
              </p>
            )}

            {/* Money */}
            <p className={LABEL}>Money</p>
            <div className={CARD}>
              <label className="relative flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3">
                <span className="flex-1 text-[17px]">Default currency</span>
                <span className="text-[15px] text-[var(--sw-muted)]">{currency}</span>
                <ChevronRight className="h-5 w-5 text-[var(--sw-muted)]" />
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  aria-label="Default currency"
                  className="absolute inset-0 cursor-pointer opacity-0"
                >
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                role="switch"
                aria-checked={simplify}
                onClick={() => setSimplify((v) => !v)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[17px]">Simplify debts</span>
                  <span className="block text-[13px] text-[var(--sw-muted)]">Combine debts so everyone settles in fewer payments</span>
                </span>
                <SwitchKnob on={simplify} />
              </button>
            </div>

            {error && <p className="pt-4 text-[15px] text-[var(--sw-err-fg)]">{error}</p>}

            {/* Danger zone */}
            <p className={LABEL}>Leave or delete</p>
            <div className={CARD}>
              <button
                type="button"
                onClick={async () => {
                  onClose();
                  await onLeave(group.id);
                }}
                className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-left text-[17px] text-[var(--sw-err-fg)]"
              >
                <LogOut className="h-5 w-5" /> Leave this group
              </button>
              <AnimatePresence initial={false} mode="wait">
                {confirmDelete ? (
                  <motion.div
                    key="confirm"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="space-y-3 px-4 py-3">
                      <p className="text-[15px]">
                        Delete &ldquo;{group.name}&rdquo;? Its expenses will no longer count in anyone&rsquo;s balances.
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={remove}
                          disabled={busy}
                          className="h-10 flex-1 rounded-full bg-[var(--sw-err-fg)] text-[15px] font-bold text-[var(--sw-bg)]"
                        >
                          Delete group
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="h-10 flex-1 rounded-full bg-[var(--sw-bg-3)] text-[15px] font-bold"
                        >
                          Keep it
                        </button>
                      </div>
                    </div>
                  </motion.div>
                ) : (
                  <motion.button
                    key="delete"
                    type="button"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    onClick={() => setConfirmDelete(true)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left text-[17px] text-[var(--sw-err-fg)]"
                  >
                    <Trash2 className="h-5 w-5" /> Delete this group
                  </motion.button>
                )}
              </AnimatePresence>
            </div>
          </div>
        </motion.form>
      )}
    </AnimatePresence>
  );
}
