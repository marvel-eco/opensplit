"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ClipboardPaste, KeyRound, UserCheck, UserPlus, Users } from "lucide-react";
import type { SplitInvitePreview } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import { parseInvite, prettyCode } from "@/lib/pending-join";
import { ROUND_BTN } from "./kit";

const EASE = [0.2, 0.8, 0.2, 1] as const;
const LABEL = "px-1 pb-2 pt-6 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";
const CARD = "overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]";

/**
 * Join a group: paste a link or type a code, see which group it is, say
 * whether you are someone already in it, then join.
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
  const [claim, setClaim] = React.useState<string | null>(null);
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
        setClaim(data.claimable.find((c) => c.emailMatches)?.userId ?? null);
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
    setClaim(null);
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
      await onJoin(preview.code, claim);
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
                <button type="submit" disabled={busy} className="h-9 rounded-full bg-[var(--sw-teal)] px-4 text-[15px] font-bold text-white disabled:opacity-50">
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
                  <span className="flex h-20 w-20 items-center justify-center rounded-[24px] bg-[var(--sw-teal)] text-white">
                    <Users className="h-9 w-9" />
                  </span>
                  <h3 className="mt-4 text-[26px] font-bold leading-tight">{g.name}</h3>
                  <p className="text-[15px] text-[var(--sw-muted)]">
                    {g.memberCount} {g.memberCount === 1 ? "person" : "people"}
                  </p>
                </div>

                {preview.data.alreadyMember ? (
                  <p className="mt-6 rounded-2xl bg-[var(--sw-tint)] px-4 py-3 text-center text-[15px]">You&rsquo;re already in this group.</p>
                ) : (
                  preview.data.claimable.length > 0 && (
                    <>
                      <p className={LABEL}>Are you one of these people?</p>
                      <div className={CARD}>
                        {[...preview.data.claimable.map((c) => ({ id: c.userId as string | null, name: c.displayName, hint: c.emailMatches ? "Matches your email" : "Their history becomes yours" })),
                          { id: null, name: "I'm new here", hint: "Join as yourself" }].map((o) => {
                          const on = claim === o.id;
                          return (
                            <button
                              key={o.id ?? "new"}
                              type="button"
                              onClick={() => setClaim(o.id)}
                              aria-pressed={on}
                              className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-left last:border-b-0"
                            >
                              <span
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] text-white"
                                style={{ background: o.id ? "#a855f7" : "#14b8a6" }}
                              >
                                {o.id ? <UserCheck className="h-[18px] w-[18px]" /> : <UserPlus className="h-[18px] w-[18px]" />}
                              </span>
                              <span className="flex-1">
                                <span className="block text-[17px]">{o.name}</span>
                                <span className="block text-[13px] text-[var(--sw-muted)]">{o.hint}</span>
                              </span>
                              <span
                                className={cn(
                                  "h-5 w-5 rounded-full border-2",
                                  on ? "border-[var(--sw-teal)] bg-[var(--sw-teal)] shadow-[inset_0_0_0_3px_var(--sw-bg-2)]" : "border-[var(--sw-line-strong)]",
                                )}
                              />
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )
                )}
              </>
            )}
          </div>

          {g && (
            <footer className="shrink-0 border-t border-[var(--sw-line)] px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => (preview.data.alreadyMember ? onOpenGroup(g.id) : void join())}
                className="mx-auto flex h-12 w-full max-w-[560px] items-center justify-center rounded-full bg-[var(--sw-teal)] text-[17px] font-bold text-white disabled:opacity-40"
              >
                {preview.data.alreadyMember ? "Open group" : busy ? "Joining…" : `Join ${g.name}`}
              </button>
            </footer>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
