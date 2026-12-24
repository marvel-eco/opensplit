"use client";

/**
 * The app's one confirmation (own-look, OL-21), drawn like the device's own:
 * an iPhone alert (two capsules side by side), a Material dialog on Android
 * (text buttons at the end), and a card on a desktop.
 */
import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { cn } from "@/lib/cn";
import { answerConfirm, currentConfirm, onConfirmChange, type OpenConfirm } from "@/lib/confirm";
import { deviceLook, type DeviceLook } from "@/lib/device-look";

export function useOpenConfirm(): OpenConfirm | null {
  return React.useSyncExternalStore(onConfirmChange, currentConfirm, () => null);
}

const PANEL: Record<DeviceLook, string> = {
  ios: "max-w-[310px] rounded-[32px] p-4 pt-5",
  android: "max-w-[340px] rounded-[28px] p-6",
  desktop: "max-w-[420px] rounded-[24px] p-6",
};
const TITLE: Record<DeviceLook, string> = {
  ios: "px-2 text-[17px] font-semibold leading-[22px]",
  android: "text-[24px] font-normal leading-8",
  desktop: "text-[20px] font-bold leading-7",
};
const BODY: Record<DeviceLook, string> = {
  ios: "mt-1.5 px-2 text-[15px] leading-5 text-[var(--sw-fg-2)]",
  android: "mt-4 text-[14px] leading-5 text-[var(--sw-muted)]",
  desktop: "mt-2 text-[15px] leading-[22px] text-[var(--sw-muted)]",
};
const ACTIONS: Record<DeviceLook, string> = {
  ios: "mt-5 flex gap-2",
  android: "-mr-2 mt-6 flex flex-wrap justify-end gap-2",
  desktop: "mt-6 flex justify-end gap-2",
};
const BUTTON: Record<DeviceLook, string> = {
  ios: "min-h-12 min-w-0 flex-1 rounded-full px-3 text-[17px] font-semibold",
  android: "min-h-12 rounded-full px-4 text-[15px] font-semibold",
  desktop: "min-h-11 rounded-full px-5 text-[15px] font-bold",
};
const CANCEL: Record<DeviceLook, string> = {
  ios: "bg-[var(--sw-bg-3)]",
  android: "active:bg-[var(--sw-bg-3)]",
  desktop: "border border-[var(--sw-line-strong)] hover:bg-[var(--sw-bg-2)]",
};

function Panel({ request, look }: { request: OpenConfirm; look: DeviceLook }) {
  const [typed, setTyped] = React.useState("");
  const [option, setOption] = React.useState(request.option?.initial ?? false);
  const panel = React.useRef<HTMLDivElement>(null);
  const danger = request.tone !== "main";
  const ready = !request.typed || typed.trim().toUpperCase() === request.typed.toUpperCase();

  React.useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!request.typed) panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // The alert is on top: what is under it stays open.
        e.stopPropagation();
        answerConfirm(false);
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;
      const stops = [...panel.current.querySelectorAll<HTMLElement>("button:not(:disabled), input")];
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at + 1) % stops.length;
      e.preventDefault();
      stops[next]?.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      before?.focus?.({ preventScroll: true });
    };
  }, [request.typed]);

  const go =
    look === "android"
      ? danger
        ? "text-[var(--sw-err-fg)] active:bg-[var(--sw-err-bg)]"
        : "active:bg-[var(--sw-bg-3)]"
      : danger
        ? "bg-[var(--sw-err-bg)] text-[var(--sw-err-fg)]"
        : "bg-[var(--sw-main)] text-[var(--sw-on-main)]";

  return (
    <motion.div
      ref={panel}
      tabIndex={-1}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-body"
      initial={{ opacity: 0, scale: look === "ios" ? 1.08 : 0.94 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: look === "ios" ? 1 : 0.97 }}
      transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
      className={cn("relative w-full bg-[var(--sw-bg-2)] outline-none text-[var(--sw-fg)] shadow-[0_16px_48px_rgba(0,0,0,0.28)]", PANEL[look])}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) answerConfirm(true, option);
        }}
      >
        <h2 id="confirm-title" className={TITLE[look]}>
          {request.title}
        </h2>
        <p id="confirm-body" className={BODY[look]}>
          {request.body}
        </p>
        {request.option && (
          <label className={cn("mt-4 flex min-h-11 items-center gap-3 text-[15px]", look === "ios" && "px-2")}>
            <input type="checkbox" checked={option} onChange={(e) => setOption(e.target.checked)} className="h-5 w-5 shrink-0 accent-[var(--sw-main)]" />
            <span>
              {request.option.label}
              {!option && request.option.whenOff && <span className="block text-[13px] text-[var(--sw-muted)]">{request.option.whenOff}</span>}
            </span>
          </label>
        )}
        {request.typed && (
          <input
            autoFocus
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            aria-label={`Type ${request.typed} to confirm`}
            placeholder={`Type ${request.typed}`}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            className="mt-4 h-12 w-full rounded-xl border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-4 text-center text-[17px] outline-none focus:border-[var(--sw-accent)]"
          />
        )}
        <div className={ACTIONS[look]}>
          <button type="button" onClick={() => answerConfirm(false)} className={cn(BUTTON[look], CANCEL[look])}>
            {request.cancel ?? "Cancel"}
          </button>
          <button type="submit" disabled={!ready} className={cn(BUTTON[look], go, "disabled:opacity-40")}>
            {request.action}
          </button>
        </div>
      </form>
    </motion.div>
  );
}

export function ConfirmHost() {
  const request = useOpenConfirm();
  const [look, setLook] = React.useState<DeviceLook>("desktop");
  React.useEffect(() => setLook(deviceLook()), []);
  return (
    <AnimatePresence>
      {request && (
        <div key={request.id} className="fixed inset-0 z-[100] flex items-center justify-center px-6 py-[max(24px,env(safe-area-inset-top))]">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => answerConfirm(false)}
            className="absolute inset-0 bg-black/45"
          />
          <Panel request={request} look={look} />
        </div>
      )}
    </AnimatePresence>
  );
}
