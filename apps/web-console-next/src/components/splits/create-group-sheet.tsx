"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronLeft, ChevronRight, Plus, Search, Share2, X } from "lucide-react";
import type { CreateSplitGroupRequest, SplitGroup, SplitGroupType } from "@saas/contracts/splits";
import { SwAvatar } from "./sw-ui";
import { NotJoinedPill } from "./not-joined-pill";
import { CURRENCIES, APP_DEFAULT_CURRENCY, resolveDefaultCurrency } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import { ROUND_BTN } from "./kit";
import { focusAtTop } from "@/lib/focus-at-top";

export interface FriendOption {
  userId: string;
  displayName: string;
  avatarColor: string;
  /** Higher sorts first in the picker (shared groups, open balances). */
  rank?: number;
}

const TOP_FRIENDS = 6;

interface CreateGroupSheetProps {
  open: boolean;
  onClose: () => void;
  /** Resolves with the new group, for the invite step. */
  onSubmit: (payload: CreateSplitGroupRequest) => Promise<SplitGroup | void>;
  /** People you already split with: tap to add. */
  friends?: FriendOption[];
  /** Share the personal invite for someone who hasn't joined. */
  onInvitePerson?: (groupId: string, userId: string, name: string) => Promise<void>;
}

const TYPES: Array<{ id: SplitGroupType; emoji: string; label: string }> = [
  { id: "trip", emoji: "✈️", label: "Trip" },
  { id: "home", emoji: "🏠", label: "Home" },
  { id: "couple", emoji: "💛", label: "Couple" },
  { id: "other", emoji: "📋", label: "Other" },
];

const LABEL = "px-1 pb-2 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";
const CARD = "overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]";

/** New group: a full page in the app's grouped-list style. */
export function CreateGroupSheet({ open, onClose, onSubmit, friends = [], onInvitePerson }: CreateGroupSheetProps) {
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [friendQuery, setFriendQuery] = React.useState("");
  const [showAllFriends, setShowAllFriends] = React.useState(false);
  const [created, setCreated] = React.useState<SplitGroup | null>(null);
  const [shared, setShared] = React.useState<Set<string>>(new Set());
  const [name, setName] = React.useState("");
  const [type, setType] = React.useState<SplitGroupType>("trip");
  const [defaultCurrency, setDefaultCurrency] = React.useState(APP_DEFAULT_CURRENCY);
  const [simplifyDebts, setSimplifyDebts] = React.useState(true);
  const [members, setMembers] = React.useState<Array<{ key: number; displayName: string; email: string }>>([]);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const keyRef = React.useRef(0);
  const nameRef = React.useRef<HTMLInputElement>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    setName("");
    setType("trip");
    setMembers([]);
    setError(null);
    setPicked(new Set());
    setFriendQuery("");
    setShowAllFriends(false);
    setCreated(null);
    setShared(new Set());
    let preferred: string | null = null;
    try {
      preferred = window.localStorage.getItem("opensplit.defaultCurrency");
    } catch {
      // storage blocked
    }
    // Same default Account shows: the saved one, else INR.
    setDefaultCurrency(resolveDefaultCurrency(preferred));
  }, [open]);

  const rankedFriends = React.useMemo(
    () => [...friends].sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0) || a.displayName.localeCompare(b.displayName)),
    [friends],
  );
  const q = friendQuery.trim().toLowerCase();
  const visibleFriends = q
    ? rankedFriends.filter((f) => f.displayName.toLowerCase().includes(q))
    : showAllFriends
      ? rankedFriends
      : rankedFriends.slice(0, TOP_FRIENDS);
  const pickedFriends = rankedFriends.filter((f) => picked.has(f.userId));
  const togglePick = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const ready = name.trim().length > 0 && !saving;
  const emoji = TYPES.find((t) => t.id === type)!.emoji;

  const addPerson = () => {
    keyRef.current += 1;
    setMembers((prev) => [...prev, { key: keyRef.current, displayName: "", email: "" }]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setSaving(true);
    setError(null);
    try {
      const group = await onSubmit({
        name: name.trim(),
        type,
        icon: type,
        defaultCurrency,
        simplifyDebts,
        members: [
          ...friends
            .filter((f) => picked.has(f.userId))
            .map((f) => ({ userId: f.userId, displayName: f.displayName, avatarColor: f.avatarColor })),
          ...members
            .filter((m) => m.displayName.trim().length > 0)
            .map((m) => ({
              displayName: m.displayName.trim(),
              ...(m.email.trim() ? { email: m.email.trim() } : {}),
            })),
        ],
      });
      // People added by name get their own invite link next.
      if (group && onInvitePerson && group.members.some((m) => m.userId.startsWith("frn_"))) setCreated(group);
      else onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the group");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.form
          onSubmit={handleSubmit}
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}
          // Focus the name once the sheet has landed: autofocus mid-slide made
          // phones scroll the page and hide the name under the keyboard.
          onAnimationComplete={(def) => {
            if (def && typeof def === "object" && "y" in def && def.y === 0) focusAtTop(nameRef.current, scrollRef.current);
          }}
          className="fixed inset-0 z-[70] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
          role="dialog"
          aria-label="New group"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
            <button type="button" aria-label="Close" onClick={onClose} className={ROUND_BTN}>
              <ChevronLeft className="h-6 w-6" />
            </button>
            <h2 className="flex-1 text-[20px] font-bold">New group</h2>
            <button type="submit" disabled={!ready} aria-label="Create group" className={cn(ROUND_BTN, ready ? "text-[var(--sw-pos)]" : "opacity-40")}>
              {saving ? (
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
              ) : (
                <Check className="h-6 w-6" />
              )}
            </button>
          </header>

          <div ref={scrollRef} className="mx-auto w-full max-w-[520px] min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+24px)] pt-5">
            {/* Name, with the group's icon */}
            <div className="flex items-center gap-3">
              <motion.span
                key={type}
                initial={{ scale: 0.7, rotate: -10 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: "spring", stiffness: 420, damping: 18 }}
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[var(--sw-teal)] text-[28px]"
                aria-hidden
              >
                {emoji}
              </motion.span>
              <input
                ref={nameRef}
                enterKeyHint="next"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Group name"
                className="h-12 min-w-0 flex-1 rounded-xl border border-[var(--sw-line-strong)] bg-transparent px-4 text-[17px] outline-none placeholder:text-[var(--sw-muted)] focus:border-[var(--sw-teal)]"
              />
            </div>

            {/* Type */}
            <p className={cn(LABEL, "pt-6")}>Type</p>
            <div className="grid grid-cols-4 gap-2">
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
                      on ? "border-[var(--sw-teal)] bg-[var(--sw-tint)] font-bold text-[var(--sw-pos)]" : "border-transparent bg-[var(--sw-bg-2)]",
                    )}
                  >
                    <span className="text-[24px]">{t.emoji}</span>
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Members */}
            {friends.length > 0 && (
              <>
                <p className={cn(LABEL, "pt-6")}>
                  Add friends{picked.size > 0 ? ` · ${picked.size} selected` : ""}
                </p>
                <div className={CARD}>
                  <label className="flex items-center gap-2 border-b border-[var(--sw-line)] px-4 py-2.5">
                    <Search className="h-4 w-4 text-[var(--sw-muted)]" />
                    <input
                      type="search"
                      value={friendQuery}
                      onChange={(e) => setFriendQuery(e.target.value)}
                      placeholder={`Search ${friends.length} friend${friends.length === 1 ? "" : "s"}`}
                      aria-label="Search friends"
                      className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--sw-muted)]"
                    />
                    {friendQuery && (
                      <button type="button" aria-label="Clear search" onClick={() => setFriendQuery("")} className="text-[var(--sw-muted)]">
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </label>
                  {pickedFriends.length > 0 && (
                    <div className="flex gap-2 overflow-x-auto border-b border-[var(--sw-line)] px-4 py-2" aria-label="Selected friends">
                      {pickedFriends.map((f) => (
                        <button
                          key={f.userId}
                          type="button"
                          onClick={() => togglePick(f.userId)}
                          aria-label={`Remove ${f.displayName}`}
                          className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--sw-tint)] pl-1 pr-2 text-[14px] font-bold text-[var(--sw-pos)]"
                        >
                          <SwAvatar name={f.displayName} color={f.avatarColor} size={24} />
                          <span className="max-w-[120px] truncate">{f.displayName.split(" ")[0]}</span>
                          <X className="h-3.5 w-3.5" />
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="max-h-[318px] overflow-y-auto overscroll-contain">
                    {visibleFriends.map((f) => {
                      const on = picked.has(f.userId);
                      return (
                        <button
                          key={f.userId}
                          type="button"
                          role="checkbox"
                          aria-checked={on}
                          onClick={() => togglePick(f.userId)}
                          className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-2.5 text-left last:border-b-0 active:bg-[var(--sw-bg-3)]"
                        >
                          <SwAvatar name={f.displayName} color={f.avatarColor} size={32} />
                          <span className="min-w-0 flex-1 truncate text-[17px]">
                            {f.displayName}
                            {f.userId.startsWith("frn_") && <NotJoinedPill />}
                          </span>
                          <span
                            className={cn(
                              "flex h-6 w-6 items-center justify-center rounded-full border-2",
                              on ? "border-[var(--sw-teal)] bg-[var(--sw-teal)] text-white" : "border-[var(--sw-line-strong)]",
                            )}
                          >
                            {on && <Check className="h-4 w-4" />}
                          </span>
                        </button>
                      );
                    })}
                    {q && visibleFriends.length === 0 && (
                      <p className="px-4 py-3 text-[15px] text-[var(--sw-muted)]">No friends match &ldquo;{friendQuery.trim()}&rdquo;</p>
                    )}
                  </div>
                  {!q && rankedFriends.length > TOP_FRIENDS && (
                    <button
                      type="button"
                      onClick={() => setShowAllFriends((v) => !v)}
                      className="flex w-full items-center justify-between border-t border-[var(--sw-line)] px-4 py-3 text-left text-[15px] font-bold text-[var(--sw-pos)]"
                    >
                      {showAllFriends ? "Show fewer" : `Show all ${rankedFriends.length} friends`}
                      <ChevronRight className={cn("h-5 w-5 transition-transform", showAllFriends ? "-rotate-90" : "rotate-90")} />
                    </button>
                  )}
                </div>
              </>
            )}

            <p className={cn(LABEL, "pt-6")}>{friends.length > 0 ? "Someone new" : "Members"}</p>
            <div className={CARD}>
              <div className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--sw-teal)] text-[13px] font-bold text-white">You</span>
                <span className="text-[17px]">You</span>
              </div>
              <AnimatePresence initial={false}>
                {members.map((m) => (
                  <motion.div
                    key={m.key}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden border-b border-[var(--sw-line)]"
                  >
                    <div className="flex items-center gap-3 px-4 py-2">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--sw-bg-3)] text-[13px] font-bold">
                        {m.displayName.trim().charAt(0).toUpperCase() || "?"}
                      </span>
                      <div className="min-w-0 flex-1">
                        <input
                          autoFocus
                          value={m.displayName}
                          onChange={(e) => setMembers((prev) => prev.map((x) => (x.key === m.key ? { ...x, displayName: e.target.value } : x)))}
                          placeholder="Name"
                          className="w-full bg-transparent text-[17px] outline-none placeholder:text-[var(--sw-muted)]"
                        />
                        <input
                          type="email"
                          value={m.email}
                          onChange={(e) => setMembers((prev) => prev.map((x) => (x.key === m.key ? { ...x, email: e.target.value } : x)))}
                          placeholder="Email (optional)"
                          className="w-full bg-transparent text-[13px] text-[var(--sw-muted)] outline-none placeholder:text-[var(--sw-muted)]"
                        />
                      </div>
                      <button
                        type="button"
                        aria-label="Remove"
                        onClick={() => setMembers((prev) => prev.filter((x) => x.key !== m.key))}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--sw-muted)]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
              <button type="button" onClick={addPerson} className="flex w-full items-center gap-3 px-4 py-3 text-left text-[17px] font-bold text-[var(--sw-pos)]">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--sw-tint)]">
                  <Plus className="h-4 w-4" />
                </span>
                Add a person
              </button>
            </div>
            <p className="px-1 pt-2 text-[13px] text-[var(--sw-muted)]">With an email they can join and see the group. You can also invite people later.</p>

            {/* Settings */}
            <p className={cn(LABEL, "pt-6")}>Settings</p>
            <div className={CARD}>
              <label className="relative flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-[17px]">
                <span className="flex-1">Currency</span>
                <span className="text-[15px] text-[var(--sw-muted)]">{defaultCurrency}</span>
                <ChevronRight className="h-5 w-5 text-[var(--sw-muted)]" />
                <select
                  value={defaultCurrency}
                  onChange={(e) => setDefaultCurrency(e.target.value)}
                  aria-label="Currency"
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
                aria-checked={simplifyDebts}
                onClick={() => setSimplifyDebts((v) => !v)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left"
              >
                <span className="flex-1">
                  <span className="block text-[17px]">Simplify debts</span>
                  <span className="block text-[13px] text-[var(--sw-muted)]">Fewer payments: settle in the fewest steps</span>
                </span>
                <span
                  className={cn(
                    "relative h-7 w-12 shrink-0 rounded-full transition-colors",
                    simplifyDebts ? "bg-[var(--sw-teal)]" : "bg-[var(--sw-line-strong)]",
                  )}
                >
                  <motion.span
                    layout
                    transition={{ type: "spring", stiffness: 600, damping: 35 }}
                    className={cn("absolute top-0.5 h-6 w-6 rounded-full bg-white shadow", simplifyDebts ? "right-0.5" : "left-0.5")}
                  />
                </span>
              </button>
            </div>

            {error && <p className="pt-4 text-[15px] text-[var(--sw-err-fg)]">{error}</p>}

            <button
              type="submit"
              disabled={!ready}
              className="mt-8 flex h-12 w-full items-center justify-center rounded-full bg-[var(--sw-teal)] text-[17px] font-bold text-white disabled:opacity-40"
            >
              {saving ? "Creating…" : "Create group"}
            </button>
          </div>
          {/* After creating: send each person added by name their invite. */}
          <AnimatePresence>
            {created && (
              <motion.div
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%" }}
                transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
                className="absolute inset-0 z-10 flex flex-col bg-[var(--sw-bg)]"
              >
                <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
                  <h2 className="flex-1 text-[20px] font-bold">Invite people</h2>
                </header>
                <div className="mx-auto w-full max-w-[520px] min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-6">
                  <div className="flex flex-col items-center text-center">
                    <span className="flex h-20 w-20 items-center justify-center rounded-[24px] bg-[var(--sw-teal)] text-white">
                      <Check className="h-10 w-10" />
                    </span>
                    <h3 className="mt-4 text-[26px] font-bold leading-tight">&ldquo;{created.name}&rdquo; is ready</h3>
                    <p className="mt-1 text-[15px] text-[var(--sw-muted)]">
                      Send each person their own link. Opening it makes them that person in the group.
                    </p>
                  </div>
                  <p className={cn(LABEL, "pt-6")}>Not joined yet</p>
                  <div className={CARD}>
                    {created.members
                      .filter((m) => m.userId.startsWith("frn_"))
                      .map((m) => (
                        <div key={m.userId} className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 last:border-b-0">
                          <SwAvatar name={m.displayName} color={m.avatarColor ?? "#5bc5a7"} size={36} />
                          <span className="min-w-0 flex-1 truncate text-[17px]">{m.displayName}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await onInvitePerson?.(created.id, m.userId, m.displayName);
                              setShared((prev) => new Set(prev).add(m.userId));
                            }}
                            className={cn(
                              "flex h-9 items-center gap-1.5 rounded-full px-3 text-[14px] font-bold",
                              shared.has(m.userId) ? "bg-[var(--sw-bg-2)] text-[var(--sw-muted)]" : "bg-[var(--sw-teal)] text-white",
                            )}
                          >
                            <Share2 className="h-4 w-4" />
                            {shared.has(m.userId) ? "Share again" : "Share invite"}
                          </button>
                        </div>
                      ))}
                  </div>
                  <p className="px-1 pt-2 text-[13px] text-[var(--sw-muted)]">You can also do this later from the group&rsquo;s members.</p>
                </div>
                <footer className="shrink-0 border-t border-[var(--sw-line)] px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
                  <button
                    type="button"
                    onClick={onClose}
                    className="mx-auto flex h-12 w-full max-w-[520px] items-center justify-center rounded-full bg-[var(--sw-teal)] text-[17px] font-bold text-white"
                  >
                    Done
                  </button>
                </footer>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.form>
      )}
    </AnimatePresence>
  );
}
