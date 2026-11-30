"use client";

import * as React from "react";
import { BellRing, Send } from "lucide-react";
import type { OpenSplit } from "@saas/sdk";
import { currentPushSubscription, disablePush, enablePush, pushSupport, type PushSupport } from "@/lib/push";
import { SwitchKnob } from "./kit";

/** "Notifications on this device": Web Push on/off, with a test send. */
export function PushCard({
  client,
  orgId,
  onToast,
  onError,
}: {
  client: OpenSplit;
  orgId: string;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [support, setSupport] = React.useState<PushSupport>("unsupported");
  const [on, setOn] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    setSupport(pushSupport());
    void currentPushSubscription().then((s) => setOn(!!s && Notification.permission === "granted"));
  }, []);

  const toggle = async () => {
    setBusy(true);
    try {
      if (on) {
        await disablePush(client, orgId);
        setOn(false);
      } else {
        await enablePush(client, orgId);
        setOn(true);
        onToast("Notifications are on for this device");
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : "Couldn't change notifications");
    } finally {
      setSupport(pushSupport());
      setBusy(false);
    }
  };

  const test = async () => {
    try {
      const r = await client.splits.sendTestPush(orgId);
      onToast(r.sent ? "Test sent. It should pop up in a moment." : "No device took it. Turn notifications off and on again.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Couldn't send a test");
    }
  };

  const hint =
    support === "ios-install"
      ? "On iPhone, add SplitEco to your Home Screen first (Account → Install the app), then turn this on from there."
      : support === "denied"
        ? "Notifications are blocked for SplitEco. Allow them in your browser or phone settings, then come back."
        : support === "unsupported"
          ? "This browser can't show notifications."
          : on
            ? "You'll get a pop-up when someone adds an expense, pays you or comments, even with SplitEco closed."
            : "Get a pop-up when someone adds an expense, pays you or comments, even with SplitEco closed.";

  return (
    <div className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={busy || support !== "ok"}
        onClick={() => void toggle()}
        className="flex w-full items-center gap-3 px-4 py-3 text-left disabled:opacity-60"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[#ef4444] text-white">
          <BellRing className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[17px]">Notifications on this device</span>
          <span className="block text-[13px] text-[var(--sw-muted)]">{hint}</span>
        </span>
        <SwitchKnob on={on} disabled={busy || support !== "ok"} />
      </button>
      {on && (
        <button
          type="button"
          onClick={() => void test()}
          className="flex w-full items-center gap-3 border-t border-[var(--sw-line)] px-4 py-3 text-left text-[15px] text-[var(--sw-link)]"
        >
          <Send className="h-4 w-4" /> Send a test notification
        </button>
      )}
    </div>
  );
}
