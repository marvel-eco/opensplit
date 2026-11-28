"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Plus, Trash2, X } from "lucide-react";
import type { CreateSplitGroupRequest, SplitGroupType } from "@saas/contracts/splits";
import { CURRENCIES, GROUP_TYPE_META } from "@/lib/splits-format";
import { cn } from "@/lib/cn";

interface CreateGroupSheetProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: CreateSplitGroupRequest) => Promise<void>;
}

export function CreateGroupSheet({ open, onClose, onSubmit }: CreateGroupSheetProps) {
  const [name, setName] = React.useState("");
  const [type, setType] = React.useState<SplitGroupType>("trip");
  const [defaultCurrency, setDefaultCurrency] = React.useState("USD");
  const [simplifyDebts, setSimplifyDebts] = React.useState(true);
  const [members, setMembers] = React.useState<Array<{ displayName: string; email: string }>>([
    { displayName: "", email: "" },
  ]);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Enter a group name");
      return;
    }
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
      setName("");
      setMembers([{ displayName: "", email: "" }]);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create group");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 backdrop-blur-xs"
          />
          <motion.div
            initial={{ y: "100%", opacity: 0.7 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border bg-background p-6 pb-safe shadow-2xl md:rounded-2xl"
          >
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">Create a group</h2>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-full p-1 text-muted-foreground hover:bg-muted"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Group name
                </label>
                <input
                  type="text"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Goa Trip, Apartment 4B"
                  className="w-full rounded-xl border bg-background px-3.5 py-2.5 text-base font-medium outline-none focus:ring-2 focus:ring-[#1CC29F]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Type
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {(Object.keys(GROUP_TYPE_META) as SplitGroupType[]).map((t) => {
                    const meta = GROUP_TYPE_META[t];
                    const active = type === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setType(t)}
                        className={cn(
                          "flex flex-col items-center gap-1 rounded-xl border py-2.5 text-xs font-semibold transition active:scale-95",
                          active
                            ? "border-[#1CC29F] bg-[#1CC29F]/12 text-[#149A7E] dark:text-[#1CC29F]"
                            : "bg-card text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <span className="text-lg">{meta.emoji}</span>
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border bg-card px-3.5 py-2.5">
                <span className="text-sm font-medium">Default currency</span>
                <select
                  value={defaultCurrency}
                  onChange={(e) => setDefaultCurrency(e.target.value)}
                  className="rounded-lg border bg-background px-2.5 py-1 text-sm font-semibold outline-none focus:ring-2 focus:ring-[#1CC29F]"
                >
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between rounded-xl border bg-card px-3.5 py-2.5">
                <div>
                  <p className="text-sm font-medium">Simplify group debts</p>
                  <p className="text-xs text-muted-foreground">
                    Automatically combine repayments to minimize transfers
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={simplifyDebts}
                  onChange={(e) => setSimplifyDebts(e.target.checked)}
                  className="h-4 w-4 accent-[#1CC29F]"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Add people (you are added automatically)
                  </label>
                  <button
                    type="button"
                    onClick={() => setMembers((p) => [...p, { displayName: "", email: "" }])}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#1CC29F]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                </div>
                {members.map((m, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Friend's name"
                      value={m.displayName}
                      onChange={(e) =>
                        setMembers((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, displayName: e.target.value } : row,
                          ),
                        )
                      }
                      className="flex-1 rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1CC29F]"
                    />
                    <input
                      type="email"
                      placeholder="Email (optional)"
                      value={m.email}
                      onChange={(e) =>
                        setMembers((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, email: e.target.value } : row,
                          ),
                        )
                      }
                      className="w-36 rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1CC29F]"
                    />
                    {members.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setMembers((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {error && <p className="text-xs font-medium text-[#FF652F]">{error}</p>}

              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-2xl bg-[#1CC29F] py-3 text-sm font-bold text-white shadow-md transition active:scale-[0.98] disabled:opacity-50"
              >
                {saving ? "Creating…" : "Create group"}
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
