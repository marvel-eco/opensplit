"use client";

import * as React from "react";
import { Check } from "lucide-react";
import type { SplitPaymentRequest } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import { firstName } from "@/lib/payment-request";
import { nameList, type Money, type Ower } from "@/lib/remind-everyone";
import { formatCents } from "@/lib/splits-format";
import { PatternAvatar } from "./kit";
import { SW_BTN, SW_BTN_GREY, SW_BTN_MAIN, SwModal } from "./sw-ui";

/** What came of one person's reminder. */
export type RemindResult = "sent" | "already" | "off" | "failed";

const RESULT_WORDS: Record<RemindResult, string> = {
  sent: "Reminder sent",
  already: "Already reminded in the last hour",
  off: "Has reminders turned off",
  failed: "Not sent. Check your connection and try again.",
};

/**
 * Everyone who owes you in one group, each with their own amount (PQ-6).
 * People with an account get a reminder with one tap. The others get a Share
 * button, one by one, because nothing can write to them for you.
 */
export function RemindEveryoneSheet({
  open,
  groupKey,
  groupName,
  owers,
  youOwe,
  requests,
  onClose,
  onRemind,
  onShare,
}: {
  open: boolean;
  /** The group it's for: another group starts with nothing sent. */
  groupKey: string | null;
  groupName: string;
  owers: Ower[];
  youOwe: string[];
  requests: readonly SplitPaymentRequest[];
  onClose: () => void;
  onRemind: (o: Ower) => Promise<RemindResult>;
  onShare: (o: Ower, owes: Money) => void;
}) {
  // Kept here and not in the sheet's body: Share closes the sheet for a moment and comes back to it.
  const [results, setResults] = React.useState<Record<string, RemindResult>>({});
  const [busy, setBusy] = React.useState(false);
  const running = React.useRef(false);
  React.useEffect(() => {
    if (groupKey) setResults({});
  }, [groupKey]);

  const joined = owers.filter((o) => o.joined);
  const left = joined.filter((o) => !results[o.userId] || results[o.userId] === "failed");
  const remind = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await Promise.all(
        left.map(async (o) => {
          const r = await onRemind(o).catch((): RemindResult => "failed");
          setResults((prev) => ({ ...prev, [o.userId]: r }));
        }),
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return (
    <SwModal open={open} onClose={onClose} title="Remind everyone" width={440}>
      <div className="px-5 pb-2 sm:px-6">
        <p className="text-[15px] text-[var(--sw-muted)]">
          {owers.length
            ? `Only people who owe you in ${groupName}. Each one sees just their own amount.`
            : `Nobody owes you in ${groupName} any more.`}
        </p>
        <ul className="mt-2" aria-live="polite">
          {owers.map((o) => {
            const result = results[o.userId];
            const who = firstName(o.name);
            const asked = requests.find((r) => r.personUserId === o.userId && r.kind === "ask" && o.owes.some((m) => m.currency === r.currency));
            const note = o.joined
              ? result
                ? RESULT_WORDS[result]
                : busy
                  ? "Sending…"
                  : "Gets a reminder in SplitEco"
              : !o.ask
                ? `You and ${who} are even, or you owe more, across your other groups`
                : asked
                  ? asked.state === "said_paid"
                    ? "Says they’ve paid. Check it on their page."
                    : asked.openedAt
                      ? "Shared, and opened"
                      : "Shared, not opened yet"
                  : "Not on SplitEco, so send the card";
            return (
              <li key={o.userId} data-ower={o.userId} className="flex items-center gap-3 border-b border-[var(--sw-line)] py-3 last:border-0">
                <PatternAvatar name={o.name} seed={o.userId} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-baseline gap-2 text-[17px]">
                    <span className="truncate">{o.name}</span>
                    <span className="shrink-0 tabular-nums text-[var(--sw-pos)]">
                      {o.owes.map((m) => formatCents(m.amountCents, m.currency)).join(" + ")}
                    </span>
                  </p>
                  <p className={cn("text-[15px]", result === "failed" ? "text-[var(--sw-err-fg)]" : "text-[var(--sw-muted)]")}>{note}</p>
                </div>
                {o.joined
                  ? result === "sent" && <Check className="h-6 w-6 shrink-0 text-[var(--sw-pos)]" aria-hidden />
                  : o.ask && (
                      <button
                        type="button"
                        aria-label={`Share the card with ${o.name}`}
                        onClick={() => onShare(o, o.ask!)}
                        className={cn(SW_BTN, SW_BTN_GREY, "min-h-11 shrink-0 px-4")}
                      >
                        Share
                      </button>
                    )}
              </li>
            );
          })}
        </ul>
        {youOwe.length > 0 && (
          <p className="pt-2 text-[15px] text-[var(--sw-muted)]">You owe {nameList(youOwe.map(firstName))}, so no reminder goes there.</p>
        )}
        {left.length > 0 ? (
          <button type="button" disabled={busy} onClick={() => void remind()} className={cn(SW_BTN, SW_BTN_MAIN, "mt-4 min-h-12 w-full text-[17px]")}>
            {busy ? "Sending…" : `Remind ${nameList(left.map((o) => firstName(o.name)))}`}
          </button>
        ) : (
          (joined.length > 0 || owers.length === 0) && (
            <button type="button" onClick={onClose} className={cn(SW_BTN, SW_BTN_MAIN, "mt-4 min-h-12 w-full text-[17px]")}>
              Done
            </button>
          )
        )}
      </div>
    </SwModal>
  );
}
