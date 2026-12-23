"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ClipboardPaste, KeyRound, UserCheck, Users } from "lucide-react";
import type { SplitInvitePreview } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import { parseInvite, prettyCode } from "@/lib/pending-join";
import { ROUND_BTN } from "./kit";

const EASE = [0.2, 0.8, 0.2, 1] as const;
const LABEL = "px-1 pb-2 pt-6 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";
const CARD = "overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]";

/**
 * Join a group: paste a link or type a code, see which group it is (and, for
 * a personal invite, who you join as), then join.
 */
export function JoinGroupSheet({
  open,
  initialCode,
  onClose,
  onPreview,
  onJoin,
  onOpenGroup,
}: {
  open: boolean;
  initialCode: string | null;
  onClose: () => void;
  onPreview: (code: string) => Promise<SplitInvitePreview>;
  onJoin: (code: string, claimUserId: string | null) => Promise<void>;
  onOpenGroup: (groupId: string) => void;
}) {
  const [input, setInput] = React.useState("");
  const [preview, setPreview] = React.useState<{ code: string; data: SplitInvitePreview } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const look = React.useCallback(
    async (raw: string) => {
      const code = parseInvite(raw);
      if (!code) return;
      setBusy(true);
      setError(null);
      try {
        const data = await onPreview(code);
        setPreview({ code, data });
      } catch {
        setPreview(null);
        setError("That link or code didn't match a group. Check it, or ask for a new one.");
      } finally {
        setBusy(false);
      }
    },
    [onPreview],
  );

  React.useEffect(() => {
    if (!open) return;
    setPreview(null);
    setError(null);
    setInput(initialCode ? prettyCode(initialCode) : "");
    if (initialCode) void look(initialCode);
  }, [open, initialCode, look]);

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      setInput(text.trim());
      void look(text);
    } catch {
      /* clipboard blocked: type it */
    }
  };

  const join = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      await onJoin(preview.code, null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't join that group");
    } finally {
      setBusy(false);
    }
  };

  const g = preview?.data.group;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ duration: 0.28, ease: EASE }}
          className="fixed inset-0 z-[70] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
          role="dialog"
          aria-label="Join a group"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
            <button type="button" aria-label="Back" onClick={onClose} className={ROUND_BTN}>
              <ChevronLeft className="h-6 w-6" />
            </button>
            <h2 className="flex-1 text-[20px] font-bold">Join a group</h2>
          </header>

          <div className="mx-auto w-full max-w-[560px] min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-2">
            <p className={LABEL}>Invite link or code</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void look(input);
              }}
              className={cn(CARD, "flex items-center gap-2 px-3 py-2")}
            >
              <KeyRound className="h-5 w-5 shrink-0 text-[var(--sw-muted)]" />
              <input
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  setPreview(null);
                }}
                placeholder="AB12-CD34-EF56 or a link"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                aria-label="Invite link or code"
                className="min-w-0 flex-1 bg-transparent py-2 font-mono text-[17px] tracking-wide outline-none placeholder:font-sans placeholder:tracking-normal placeholder:text-[var(--sw-muted)]"
              />
              {input.trim() ? (
                <button type="submit" disabled={busy} className="h-9 rounded-full bg-[var(--sw-main)] px-4 text-[15px] font-bold text-[var(--sw-on-main)] disabled:opacity-50">
                  {busy && !preview ? "…" : "Find"}
                </button>
              ) : (
                <button type="button" onClick={() => void paste()} className="flex h-9 items-center gap-1.5 rounded-full bg-[var(--sw-bg)] px-3 text-[15px] font-bold">
                  <ClipboardPaste className="h-4 w-4" /> Paste
                </button>
              )}
            </form>
            {!preview && !error && (
              <p className="px-1 pt-3 text-[13px] text-[var(--sw-muted)]">
                Ask someone in the group to send you its link, or read you the code from Invite to group.
              </p>
            )}
            {error && <p className="px-1 pt-3 text-[15px] text-[var(--sw-err-fg)]">{error}</p>}

            {g && (
              <>
                <div className="mt-6 flex flex-col items-center text-center">
                  <span className="flex h-20 w-20 items-center justify-center rounded-[24px] bg-[var(--sw-main)] text-[var(--sw-on-main)]">
                    <Users className="h-9 w-9" />
                  </span>
                  <h3 className="mt-4 text-[26px] font-bold leading-tight">{g.name}</h3>
                  <p className="text-[15px] text-[var(--sw-muted)]">
                    {g.memberCount} {g.memberCount === 1 ? "person" : "people"}
                  </p>
                </div>

                {preview.data.used ? (
                  <p className="mt-6 rounded-2xl bg-[var(--sw-bg-2)] px-4 py-3 text-center text-[15px]">
                    Someone already used this invite. Ask {preview.data.person?.invitedBy ?? "the group"} for a new one.
                  </p>
                ) : preview.data.alreadyMember ? (
                  <p className="mt-6 rounded-2xl bg-[var(--sw-tint)] px-4 py-3 text-center text-[15px]">You&rsquo;re already in this group.</p>
                ) : preview.data.person ? (
                  <div className="mt-6 flex items-center gap-3 rounded-2xl bg-[var(--sw-bg-2)] px-4 py-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--sw-bg-3)] text-[var(--sw-fg)]">
                      <UserCheck className="h-[18px] w-[18px]" />
                    </span>
                    <span className="flex-1 text-[15px]">
                      You&rsquo;ll join as <b>{preview.data.person.displayName}</b>
                      {preview.data.person.invitedBy ? `, invited by ${preview.data.person.invitedBy}` : ""}. What they paid and owe
                      becomes yours.
                    </span>
                  </div>
                ) : preview.data.claimable.length > 0 ? (
                  <p className="mt-6 rounded-2xl bg-[var(--sw-tint)] px-4 py-3 text-center text-[15px]">
                    You were added as <b>{preview.data.claimable[0]!.displayName}</b> with your email, so you&rsquo;ll join as them.
                  </p>
                ) : (
                  <p className="mt-6 px-1 text-center text-[13px] text-[var(--sw-muted)]">
                    You&rsquo;ll join as yourself. If someone added you by name, ask them for your personal invite link instead.
                  </p>
                )}
              </>
            )}
          </div>

          {g && (
            <footer className="shrink-0 border-t border-[var(--sw-line)] px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
              <button
                type="button"
                disabled={busy || !!preview.data.used}
                onClick={() => (preview.data.alreadyMember ? onOpenGroup(g.id) : void join())}
                className="mx-auto flex h-12 w-full max-w-[560px] items-center justify-center rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] disabled:opacity-40"
              >
                {preview.data.alreadyMember ? "Open group" : busy ? "Joining…" : preview.data.person ? `Join as ${preview.data.person.displayName}` : `Join ${g.name}`}
              </button>
            </footer>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
