"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import type { CreateSplitGroupRequest, SplitGroupType } from "@saas/contracts/splits";
import { CURRENCIES } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import { ROUND_BTN } from "./kit";

interface CreateGroupSheetProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: CreateSplitGroupRequest) => Promise<void>;
}

const TYPES: Array<{ id: SplitGroupType; emoji: string; label: string }> = [
  { id: "trip", emoji: "✈️", label: "Trip" },
  { id: "home", emoji: "🏠", label: "Home" },
  { id: "couple", emoji: "💛", label: "Couple" },
  { id: "other", emoji: "📋", label: "Other" },
];

const LABEL = "px-1 pb-2 text-[12px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";
const CARD = "overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]";

/** New group: a full page in the app's grouped-list style. */
export function CreateGroupSheet({ open, onClose, onSubmit }: CreateGroupSheetProps) {
  const [name, setName] = React.useState("");
  const [type, setType] = React.useState<SplitGroupType>("trip");
  const [defaultCurrency, setDefaultCurrency] = React.useState("USD");
  const [simplifyDebts, setSimplifyDebts] = React.useState(true);
  const [members, setMembers] = React.useState<Array<{ key: number; displayName: string; email: string }>>([]);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const keyRef = React.useRef(0);

  React.useEffect(() => {
    if (!open) return;
    setName("");
    setType("trip");
    setMembers([]);
    setError(null);
    try {
      const preferred = window.localStorage.getItem("opensplit.defaultCurrency");
      if (preferred) setDefaultCurrency(preferred);
    } catch {
      // storage blocked
    }
  }, [open]);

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
      await onSubmit({
        name: name.trim(),
        type,
        icon: type,
        defaultCurrency,
        simplifyDebts,
        members: members
          .filter((m) => m.displayName.trim().length > 0)
          .map((m) => ({
            displayName: m.displayName.trim(),
            ...(m.email.trim() ? { email: m.email.trim() } : {}),
          })),
      });
      onClose();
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

          <div className="mx-auto w-full max-w-[520px] min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+24px)] pt-5">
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
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Group name"
                className="h-12 min-w-0 flex-1 rounded-xl border border-[var(--sw-line-strong)] bg-transparent px-4 text-[16px] outline-none placeholder:text-[var(--sw-muted)] focus:border-[var(--sw-teal)]"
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
                      "flex flex-col items-center gap-1 rounded-2xl border py-3 text-[12px]",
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
            <p className={cn(LABEL, "pt-6")}>Members</p>
            <div className={CARD}>
              <div className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--sw-teal)] text-[12px] font-bold text-white">You</span>
                <span className="text-[16px]">You</span>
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
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--sw-bg-3)] text-[12px] font-bold">
                        {m.displayName.trim().charAt(0).toUpperCase() || "?"}
                      </span>
                      <div className="min-w-0 flex-1">
                        <input
                          autoFocus
                          value={m.displayName}
                          onChange={(e) => setMembers((prev) => prev.map((x) => (x.key === m.key ? { ...x, displayName: e.target.value } : x)))}
                          placeholder="Name"
                          className="w-full bg-transparent text-[16px] outline-none placeholder:text-[var(--sw-muted)]"
                        />
                        <input
                          type="email"
                          value={m.email}
                          onChange={(e) => setMembers((prev) => prev.map((x) => (x.key === m.key ? { ...x, email: e.target.value } : x)))}
                          placeholder="Email (optional)"
                          className="w-full bg-transparent text-[12px] text-[var(--sw-muted)] outline-none placeholder:text-[var(--sw-muted)]"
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
              <button type="button" onClick={addPerson} className="flex w-full items-center gap-3 px-4 py-3 text-left text-[16px] font-bold text-[var(--sw-pos)]">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--sw-tint)]">
                  <Plus className="h-4 w-4" />
                </span>
                Add a person
              </button>
            </div>
            <p className="px-1 pt-2 text-[12px] text-[var(--sw-muted)]">With an email they can join and see the group. You can also invite people later.</p>

            {/* Settings */}
            <p className={cn(LABEL, "pt-6")}>Settings</p>
            <div className={CARD}>
              <label className="relative flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-[16px]">
                <span className="flex-1">Currency</span>
                <span className="text-[14px] text-[var(--sw-muted)]">{defaultCurrency}</span>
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
                  <span className="block text-[16px]">Simplify debts</span>
                  <span className="block text-[12px] text-[var(--sw-muted)]">Fewer payments: settle in the fewest steps</span>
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

            {error && <p className="pt-4 text-[14px] text-[var(--sw-err-fg)]">{error}</p>}

            <button
              type="submit"
              disabled={!ready}
              className="mt-8 flex h-12 w-full items-center justify-center rounded-full bg-[var(--sw-teal)] text-[16px] font-bold text-white disabled:opacity-40"
            >
              {saving ? "Creating…" : "Create group"}
            </button>
          </div>
        </motion.form>
      )}
    </AnimatePresence>
  );
}
