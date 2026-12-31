"use client";

import * as React from "react";
import type { SplitPaymentRequest } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import { formatCents } from "@/lib/splits-format";
import { firstName } from "@/lib/payment-request";
import { SW_BTN, SW_BTN_GREY, SW_BTN_MAIN } from "./sw-ui";

/** What a panel says about an open request: a headline and where it stands. */
export function requestWords(r: SplitPaymentRequest, name: string): { title: string; text: string } {
  const who = firstName(name);
  const money = formatCents(r.saidCents ?? r.amountCents, r.currency);
  if (r.state === "said_paid") return { title: `${who} says they’ve paid ${money}`, text: "Check your bank or UPI app first. Did it arrive?" };
  const seen = r.openedAt ? `${who} has opened it.` : "Not opened yet.";
  if (r.kind === "ask") {
    return { title: `Request for ${money} shared`, text: r.notYetAt ? `You said the money hadn’t come. ${who} can see that on the link.` : seen };
  }
  return {
    title: `Told ${who} you sent ${money}`,
    text: r.notYetAt ? `${who} says it hasn’t arrived yet. Check the payment in your bank or UPI app.` : `${seen} It clears when they confirm.`,
  };
}

/**
 * An open payment request on the person's page (PQ-3): shared, opened, and
 * then "says they've paid", which waits for you. Nothing clears until you say
 * the money came.
 */
export function RequestPanel({
  request,
  name,
  onConfirm,
  onNotYet,
  onCancel,
}: {
  request: SplitPaymentRequest;
  name: string;
  onConfirm: () => Promise<void>;
  onNotYet: () => Promise<void>;
  onCancel: () => Promise<void>;
}) {
  const [busy, setBusy] = React.useState<string | null>(null);
  // A ref as well: the second half of a double tap comes before the next render.
  const running = React.useRef(false);
  const run = (what: string, fn: () => Promise<void>) => async () => {
    if (running.current) return;
    running.current = true;
    setBusy(what);
    try {
      await fn();
    } finally {
      running.current = false;
      setBusy(null);
    }
  };
  const { title, text } = requestWords(request, name);
  return (
    <section role="status" className="rounded-3xl bg-[var(--sw-bg-2)] p-4" data-request-state={request.state}>
      <p className="text-[17px] font-bold">{title}</p>
      <p className="mt-0.5 text-[15px] text-[var(--sw-muted)]">{text}</p>
      {request.state === "said_paid" ? (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <button type="button" disabled={!!busy} onClick={run("no", onNotYet)} className={cn(SW_BTN, SW_BTN_GREY, "min-h-11")}>
            Not yet
          </button>
          <button type="button" disabled={!!busy} onClick={run("yes", onConfirm)} className={cn(SW_BTN, SW_BTN_MAIN, "min-h-11")}>
            {busy === "yes" ? "Recording…" : "Yes, it came"}
          </button>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-x-5">
          <a href={`/pay/${request.code}#see`} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center text-[15px] font-bold">
            See what {firstName(name)} gets
          </a>
          <button type="button" disabled={!!busy} onClick={run("cancel", onCancel)} className="min-h-11 text-[15px] font-bold text-[var(--sw-muted)]">
            Stop the link
          </button>
        </div>
      )}
    </section>
  );
}
