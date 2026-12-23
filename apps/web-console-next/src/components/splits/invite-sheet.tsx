"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronLeft, Copy, KeyRound, Link2, MessageCircle, RefreshCw, Share2 } from "lucide-react";
import type { SplitGroup } from "@saas/contracts/splits";
import { joinUrl, prettyCode } from "@/lib/pending-join";
import { ROUND_BTN } from "./kit";

const EASE = [0.2, 0.8, 0.2, 1] as const;
const LABEL = "px-1 pb-2 pt-6 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";
const CARD = "overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]";
const ROW = "flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-left last:border-b-0";

function Tile({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--sw-bg-3)] text-[var(--sw-fg)]" data-tint={color}>
      {children}
    </span>
  );
}

/** Invite people to a group: share the link, or read out the code. */
export function InviteSheet({
  group,
  onClose,
  onReset,
}: {
  group: SplitGroup | null;
  onClose: () => void;
  onReset: (groupId: string) => Promise<void>;
}) {
  const [copied, setCopied] = React.useState<"link" | "code" | null>(null);
  const [confirmReset, setConfirmReset] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    setCopied(null);
    setConfirmReset(false);
  }, [group?.id]);

  const link = group ? joinUrl(group.inviteCode) : "";
  const message = group ? `Join "${group.name}" on SplitEco to split expenses with me: ${link}` : "";
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copy = async (what: "link" | "code") => {
    if (!group) return;
    await navigator.clipboard.writeText(what === "link" ? link : prettyCode(group.inviteCode));
    setCopied(what);
    window.setTimeout(() => setCopied(null), 1800);
  };
  const share = async () => {
    if (!group) return;
    try {
      await navigator.share({ title: `Join ${group.name}`, text: `Join "${group.name}" on SplitEco`, url: link });
    } catch {
      /* closed the share sheet */
    }
  };
  const reset = async () => {
    if (!group) return;
    setBusy(true);
    try {
      await onReset(group.id);
      setConfirmReset(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {group && (
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ duration: 0.28, ease: EASE }}
          className="fixed inset-0 z-[70] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
          role="dialog"
          aria-label="Invite to group"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
            <button type="button" aria-label="Back" onClick={onClose} className={ROUND_BTN}>
              <ChevronLeft className="h-6 w-6" />
            </button>
            <h2 className="flex-1 text-[20px] font-bold">Invite to group</h2>
          </header>

          <div className="mx-auto w-full max-w-[560px] min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-6">
            <div className="flex flex-col items-center text-center">
              <span className="flex h-20 w-20 items-center justify-center rounded-[24px] bg-[var(--sw-main)] text-[var(--sw-on-main)]">
                <Link2 className="h-9 w-9" />
              </span>
              <h3 className="mt-4 text-[26px] font-bold leading-tight">{group.name}</h3>
              <p className="mt-1 max-w-[360px] text-[15px] text-[var(--sw-muted)]">
                Anyone with the link or code can join, see this group&rsquo;s expenses and add their own.
              </p>
            </div>

            <p className={LABEL}>Invite link</p>
            <div className={CARD}>
              <div className="border-b border-[var(--sw-line)] px-4 py-3">
                <p className="truncate font-mono text-[14px] text-[var(--sw-fg-2)]" title={link}>{link}</p>
              </div>
              {canShare && (
                <button type="button" onClick={() => void share()} className={ROW}>
                  <Tile color="#14b8a6"><Share2 className="h-[18px] w-[18px]" /></Tile>
                  <span className="flex-1 text-[17px]">Share link</span>
                </button>
              )}
              <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" className={ROW}>
                <Tile color="#22c55e"><MessageCircle className="h-[18px] w-[18px]" /></Tile>
                <span className="flex-1 text-[17px]">Send on WhatsApp</span>
              </a>
              <button type="button" onClick={() => void copy("link")} className={ROW}>
                <Tile color="#3b82f6">{copied === "link" ? <Check className="h-[18px] w-[18px]" /> : <Copy className="h-[18px] w-[18px]" />}</Tile>
                <span className="flex-1 text-[17px]">{copied === "link" ? "Link copied" : "Copy link"}</span>
              </button>
            </div>

            <p className={LABEL}>Or join with a code</p>
            <div className={CARD}>
              <button type="button" onClick={() => void copy("code")} className="flex w-full flex-col items-center gap-1 px-4 py-5">
                <span className="font-mono text-[28px] font-bold tracking-[0.12em] tabular-nums">{prettyCode(group.inviteCode)}</span>
                <span className="flex items-center gap-1.5 text-[13px] text-[var(--sw-muted)]">
                  {copied === "code" ? <Check className="h-3.5 w-3.5" /> : <KeyRound className="h-3.5 w-3.5" />}
                  {copied === "code" ? "Code copied" : "Tap to copy. They enter it under Account → Join a group"}
                </span>
              </button>
            </div>

            <p className={LABEL}>Manage</p>
            <div className={CARD}>
              {!confirmReset ? (
                <button type="button" onClick={() => setConfirmReset(true)} className={ROW}>
                  <Tile color="#f97316"><RefreshCw className="h-[18px] w-[18px]" /></Tile>
                  <span className="flex-1">
                    <span className="block text-[17px]">Reset link and code</span>
                    <span className="block text-[13px] text-[var(--sw-muted)]">The old ones stop working. Members stay.</span>
                  </span>
                </button>
              ) : (
                <div className="px-4 py-3">
                  <p className="text-[15px]">Make a new link? Anyone holding the old one won&rsquo;t be able to join.</p>
                  <div className="mt-3 flex gap-2">
                    <button type="button" onClick={() => setConfirmReset(false)} className="h-11 flex-1 rounded-full bg-[var(--sw-bg)] text-[15px] font-bold">
                      Keep
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void reset()}
                      className="h-11 flex-1 rounded-full bg-[var(--sw-main)] text-[15px] font-bold text-[var(--sw-on-main)] disabled:opacity-50"
                    >
                      {busy ? "Resetting…" : "Reset"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
