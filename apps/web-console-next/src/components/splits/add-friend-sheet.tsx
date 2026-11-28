"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, Check, Mail, User as UserIcon } from "lucide-react";
import type { SplitGroup } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import { ROUND_BTN } from "./kit";

/** Add friends: a full page with a grouped form and group chips. */
export function AddFriendSheet({
  open,
  groups,
  onClose,
  onAdd,
}: {
  open: boolean;
  groups: SplitGroup[];
  onClose: () => void;
  onAdd: (groupId: string | null, displayName: string, email: string | null) => Promise<void>;
}) {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [groupId, setGroupId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setName("");
    setEmail("");
    setError(null);
    setGroupId("");
  }, [open]);

  const ready = name.trim().length > 0 && !busy;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await onAdd(groupId || null, name.trim(), email.trim() || null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add friend");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.form
          onSubmit={submit}
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
          className="fixed inset-0 z-[70] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
          role="dialog"
          aria-label="Add friends"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
            <button type="button" aria-label="Back" onClick={onClose} className={ROUND_BTN}>
              <ChevronLeft className="h-6 w-6" />
            </button>
            <h2 className="flex-1 text-[20px] font-bold">Add friends</h2>
            <button
              type="submit"
              disabled={!ready}
              aria-label="Add friend"
              className={cn(ROUND_BTN, ready ? "text-[var(--sw-pos)]" : "opacity-40")}
            >
              {busy ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Check className="h-6 w-6" />}
            </button>
          </header>
          <div className="mx-auto w-full max-w-[520px] min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+24px)] pt-5">
            <div className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
              <label className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4">
                <UserIcon className="h-5 w-5 shrink-0 text-[var(--sw-muted)]" />
                <input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Name"
                  className="h-[52px] min-w-0 flex-1 bg-transparent text-[16px] outline-none"
                />
              </label>
              <label className="flex items-center gap-3 px-4">
                <Mail className="h-5 w-5 shrink-0 text-[var(--sw-muted)]" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email (optional)"
                  className="h-[52px] min-w-0 flex-1 bg-transparent text-[16px] outline-none"
                />
              </label>
            </div>
            <p className="px-1 pt-2 text-[12px] text-[var(--sw-muted)]">
              With an email they can sign in and claim their balances. Without one they stay a placeholder you track for them.
            </p>

            {groups.length > 0 && (
              <>
                <p className="px-1 pb-2 pt-6 text-[12px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">Also add to a group</p>
                <div className="flex flex-wrap gap-2">
                  <Chip on={groupId === ""} onClick={() => setGroupId("")}>
                    Just a friend
                  </Chip>
                  {groups.map((g) => (
                    <Chip key={g.id} on={groupId === g.id} onClick={() => setGroupId(g.id)}>
                      {g.name}
                    </Chip>
                  ))}
                </div>
              </>
            )}
            {error && <p className="pt-4 text-[14px] text-[var(--sw-err-fg)]">{error}</p>}
            <button
              type="submit"
              disabled={!ready}
              className="mt-8 w-full rounded-full bg-[var(--sw-teal)] py-3 text-[16px] font-bold text-white disabled:opacity-40"
            >
              {busy ? "Adding…" : "Add friend"}
            </button>
          </div>
        </motion.form>
      )}
    </AnimatePresence>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1.5 text-[14px]",
        on ? "border-[var(--sw-teal)] bg-[var(--sw-teal)] font-bold text-white" : "border-[var(--sw-line-strong)]",
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5 truncate">{children}</span>
    </button>
  );
}
