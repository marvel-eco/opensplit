"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BookUser, Check, ChevronRight, Plus, Search, Share2, X } from "lucide-react";
import { canPickContact, pickContact } from "@/lib/native";
import { GroupTypeArt } from "./group-type-art";
import type { CreateSplitGroupRequest, SplitGroup, SplitGroupType } from "@saas/contracts/splits";
import { SwAvatar } from "./sw-ui";
import { NotJoinedPill } from "./not-joined-pill";
import { CURRENCIES, APP_DEFAULT_CURRENCY, resolveDefaultCurrency } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import { BackIcon, ROUND_BTN } from "./kit";
import { focusAtTop } from "@/lib/focus-at-top";

export interface FriendOption {
  userId: string;
  displayName: string;
  avatarColor: string;
  /** Higher sorts first in the picker (shared groups, open balances). */
  rank?: number;
}


interface CreateGroupSheetProps {
  /** You, for your own picture in the list. */
  me: { userId: string; name: string };
  open: boolean;
  onClose: () => void;
  /** Resolves with the new group, for the invite step. */
  onSubmit: (payload: CreateSplitGroupRequest) => Promise<SplitGroup | void>;
  /** People you already split with: tap to add. */
  friends?: FriendOption[];
  /** Share the personal invite for someone who hasn't joined. */
  onInvitePerson?: (groupId: string, userId: string, name: string) => Promise<void>;
}

const TYPES: Array<{ id: SplitGroupType; label: string }> = [
  { id: "trip", label: "Trip" },
  { id: "home", label: "Home" },
  { id: "couple", label: "Couple" },
  { id: "other", label: "Other" },
];


const LABEL = "px-1 pb-2 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";
const CARD = "overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]";

/** New group: a full page in the app's grouped-list style. */
export function CreateGroupSheet({ me, open, onClose, onSubmit, friends = [], onInvitePerson }: CreateGroupSheetProps) {
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [friendQuery, setFriendQuery] = React.useState("");
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const searchRef = React.useRef<HTMLInputElement>(null);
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
    setPickerOpen(false);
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
  const visibleFriends = q ? rankedFriends.filter((f) => f.displayName.toLowerCase().includes(q)) : rankedFriends;
  // Typed a name that isn't a friend (or someone already added): offer it as someone new.
  const canAddNew =
    q.length > 0 &&
    !rankedFriends.some((f) => f.displayName.toLowerCase() === q) &&
    !members.some((m) => m.displayName.trim().toLowerCase() === q);
  const pickedFriends = rankedFriends.filter((f) => picked.has(f.userId));
  const togglePick = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const ready = name.trim().length > 0 && !saving;

  // MB-4: the phone's contacts picker, where there is one (the app, Chrome on Android).
  const [canContacts, setCanContacts] = React.useState(false);
  React.useEffect(() => setCanContacts(canPickContact()), []);
  const addNewPerson = (displayName: string) => {
    keyRef.current += 1;
    setMembers((prev) => [...prev, { key: keyRef.current, displayName, email: "" }]);
    setFriendQuery("");
    searchRef.current?.focus({ preventScroll: true });
  };
  const openPicker = () => {
    setFriendQuery("");
    setPickerOpen(true);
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
          <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,calc(env(safe-area-inset-top)_+_4px))]">
            <button type="button" aria-label="Close" onClick={onClose} className={ROUND_BTN}>
              <BackIcon />
            </button>
            <h2 className="flex-1 text-[20px] font-bold">New group</h2>
            <button type="submit" disabled={!ready} aria-label="Create group" className={cn(ROUND_BTN, ready ? "bg-[var(--sw-main)] text-[var(--sw-on-main)]" : "opacity-40")}>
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
                className="flex shrink-0"
              >
                <GroupTypeArt type={type} size={56} playing />
              </motion.span>
              <input
                ref={nameRef}
                enterKeyHint="next"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Group name"
                className="h-12 min-w-0 flex-1 rounded-xl border border-[var(--sw-line-strong)] bg-transparent px-4 text-[17px] outline-none placeholder:text-[var(--sw-muted)] focus:border-[var(--sw-accent)]"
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
                      on ? "border-[var(--sw-accent)] bg-[var(--sw-tint)] font-bold text-[var(--sw-fg)]" : "border-transparent bg-[var(--sw-bg-2)]",
                    )}
                  >
                    <GroupTypeArt type={t.id} size={40} playing={on} />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Members: everyone in one list, added from the Add people screen */}
            <p className={cn(LABEL, "pt-6")}>
              Members · {1 + pickedFriends.length + members.length}
            </p>
            <div className={CARD}>
              <div className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3">
                <SwAvatar name={me.name} seed={me.userId} size={32} />
                <span className="text-[17px]">You</span>
              </div>
              <AnimatePresence initial={false}>
                {pickedFriends.map((f) => (
                  <motion.div
                    key={f.userId}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden border-b border-[var(--sw-line)]"
                  >
                    <div className="flex items-center gap-3 px-4 py-2.5">
                      <SwAvatar name={f.displayName} seed={f.userId} size={32} />
                      <span className="min-w-0 flex-1 truncate text-[17px]">
                        {f.displayName}
                        {f.userId.startsWith("frn_") && <NotJoinedPill />}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${f.displayName}`}
                        onClick={() => togglePick(f.userId)}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--sw-muted)]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </motion.div>
                ))}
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
                      <SwAvatar name={m.displayName} seed={m.displayName} size={32} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[17px]">{m.displayName}</p>
                        <input
                          type="email"
                          value={m.email}
                          onChange={(e) => setMembers((prev) => prev.map((x) => (x.key === m.key ? { ...x, email: e.target.value } : x)))}
                          placeholder="Add email (optional)"
                          aria-label={`Email for ${m.displayName}`}
                          className="w-full bg-transparent text-[16px] text-[var(--sw-muted)] outline-none placeholder:text-[var(--sw-muted)]"
                        />
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${m.displayName}`}
                        onClick={() => setMembers((prev) => prev.filter((x) => x.key !== m.key))}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--sw-muted)]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
              <button type="button" onClick={openPicker} className="flex w-full items-center gap-3 px-4 py-3 text-left text-[17px] font-bold text-[var(--sw-fg)]">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--sw-tint)]">
                  <Plus className="h-4 w-4" />
                </span>
                Add people
              </button>
            </div>
            <p className="px-1 pt-2 text-[13px] text-[var(--sw-muted)]">Pick friends or add anyone by name. You can also invite people later.</p>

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
                    simplifyDebts ? "bg-[var(--sw-mark)]" : "bg-[var(--sw-line-strong)]",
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
              className="mt-8 flex h-12 w-full items-center justify-center rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] disabled:opacity-40"
            >
              {saving ? "Creating…" : "Create group"}
            </button>
          </div>
          {/* Add people: search friends, or add a new name */}
          <AnimatePresence>
            {pickerOpen && (
              <motion.div
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%" }}
                transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
                onAnimationComplete={(def) => {
                  if (def && typeof def === "object" && "x" in def && def.x === 0) searchRef.current?.focus({ preventScroll: true });
                }}
                className="absolute inset-0 z-10 flex flex-col bg-[var(--sw-bg)]"
                role="dialog"
                aria-label="Add people"
              >
                <header className="flex shrink-0 items-center gap-3 px-4 pb-2 pt-[max(12px,calc(env(safe-area-inset-top)_+_4px))]">
                  <button type="button" aria-label="Back" onClick={() => setPickerOpen(false)} className={ROUND_BTN}>
                    <BackIcon />
                  </button>
                  <h2 className="flex-1 text-[20px] font-bold">Add people</h2>
                  <button type="button" onClick={() => setPickerOpen(false)} className="h-9 rounded-full px-3 text-[16px] font-bold text-[var(--sw-fg)]">
                    Done{pickedFriends.length + members.length ? ` · ${pickedFriends.length + members.length}` : ""}
                  </button>
                </header>
                <label className="mx-4 flex shrink-0 items-center gap-2 rounded-xl bg-[var(--sw-bg-2)] px-3 py-2">
                  <Search className="h-4 w-4 text-[var(--sw-muted)]" />
                  <input
                    ref={searchRef}
                    type="text"
                    inputMode="search"
                    enterKeyHint="done"
                    autoComplete="off"
                    value={friendQuery}
                    onChange={(e) => setFriendQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      // One friend matches: pick them. Otherwise add the typed name.
                      if (q && visibleFriends.length === 1) {
                        if (!picked.has(visibleFriends[0]!.userId)) togglePick(visibleFriends[0]!.userId);
                        setFriendQuery("");
                      } else if (canAddNew) addNewPerson(friendQuery.trim());
                    }}
                    placeholder={friends.length > 0 ? "Search friends or type a name" : "Type a name"}
                    aria-label="Search friends or type a name"
                    className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[var(--sw-muted)]"
                  />
                  {friendQuery && (
                    <button type="button" aria-label="Clear search" onClick={() => setFriendQuery("")} className="text-[var(--sw-muted)]">
                      <X className="h-4 w-4" />
                    </button>
                  )}
                  {canContacts && (
                    <button
                      type="button"
                      aria-label="Pick from contacts"
                      title="Pick from contacts"
                      onClick={() => {
                        void pickContact().then((c) => {
                          if (c) setFriendQuery(c.name);
                        });
                      }}
                      className="-mr-1 flex h-8 w-8 items-center justify-center text-[var(--sw-fg)]"
                    >
                      <BookUser className="h-5 w-5" />
                    </button>
                  )}
                </label>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[calc(env(safe-area-inset-bottom)+16px)] pt-2">
                  {canAddNew && (
                    <button
                      type="button"
                      onClick={() => addNewPerson(friendQuery.trim())}
                      className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-left active:bg-[var(--sw-bg-3)]"
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--sw-tint)] text-[var(--sw-fg)]">
                        <Plus className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[17px]">
                        Add <b>&ldquo;{friendQuery.trim()}&rdquo;</b> as someone new
                      </span>
                    </button>
                  )}
                  {/* People typed in or picked from contacts stay in view, ticked; a tap takes them off. */}
                  {!q && members.length > 0 && (
                    <>
                      <p className="px-4 pb-1 pt-3 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">Added</p>
                      {members.map((m) => (
                        <button
                          key={m.key}
                          type="button"
                          role="checkbox"
                          aria-checked
                          onClick={() => setMembers((prev) => prev.filter((x) => x.key !== m.key))}
                          className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-2.5 text-left active:bg-[var(--sw-bg-3)]"
                        >
                          <SwAvatar name={m.displayName} seed={m.displayName} size={32} />
                          <span className="min-w-0 flex-1 truncate text-[17px]">{m.displayName}</span>
                          <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-[var(--sw-main)] bg-[var(--sw-main)] text-[var(--sw-on-main)]">
                            <Check className="h-4 w-4" />
                          </span>
                        </button>
                      ))}
                    </>
                  )}
                  {visibleFriends.length > 0 && (
                    <p className="px-4 pb-1 pt-3 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">
                      {q ? "Friends" : "Your friends"}
                    </p>
                  )}
                  {visibleFriends.map((f) => {
                    const on = picked.has(f.userId);
                    return (
                      <button
                        key={f.userId}
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        onClick={() => {
                          togglePick(f.userId);
                          // Picked from a search: clear it for the next person.
                          if (q && !on) {
                            setFriendQuery("");
                            searchRef.current?.focus({ preventScroll: true });
                          }
                        }}
                        className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-2.5 text-left active:bg-[var(--sw-bg-3)]"
                      >
                        <SwAvatar name={f.displayName} seed={f.userId} size={32} />
                        <span className="min-w-0 flex-1 truncate text-[17px]">
                          {f.displayName}
                          {f.userId.startsWith("frn_") && <NotJoinedPill />}
                        </span>
                        <span
                          className={cn(
                            "flex h-6 w-6 items-center justify-center rounded-full border-2",
                            on ? "border-[var(--sw-main)] bg-[var(--sw-main)] text-[var(--sw-on-main)]" : "border-[var(--sw-line-strong)]",
                          )}
                        >
                          {on && <Check className="h-4 w-4" />}
                        </span>
                      </button>
                    );
                  })}
                  {!q && friends.length === 0 && members.length === 0 && (
                    <p className="px-4 py-6 text-center text-[15px] text-[var(--sw-muted)]">Type a name to add someone. They can join later from an invite link.</p>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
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
                <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,calc(env(safe-area-inset-top)_+_4px))]">
                  <h2 className="flex-1 text-[20px] font-bold">Invite people</h2>
                </header>
                <div className="mx-auto w-full max-w-[520px] min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-6">
                  <div className="flex flex-col items-center text-center">
                    <span className="flex h-20 w-20 items-center justify-center rounded-[24px] bg-[var(--sw-main)] text-[var(--sw-on-main)]">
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
                          <SwAvatar name={m.displayName} seed={m.userId} size={36} />
                          <span className="min-w-0 flex-1 truncate text-[17px]">{m.displayName}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await onInvitePerson?.(created.id, m.userId, m.displayName);
                              setShared((prev) => new Set(prev).add(m.userId));
                            }}
                            className={cn(
                              "flex h-9 items-center gap-1.5 rounded-full px-3 text-[14px] font-bold",
                              shared.has(m.userId) ? "bg-[var(--sw-bg-2)] text-[var(--sw-muted)]" : "bg-[var(--sw-main)] text-[var(--sw-on-main)]",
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
                    className="mx-auto flex h-12 w-full max-w-[520px] items-center justify-center rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)]"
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
