"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Splitwise look primitives. Splitwise's web modals are Bootstrap 2 modals:
 * a black 50% backdrop that fades in, and a white, barely rounded box that
 * slides down from above (translateY -25% → 0, 300ms ease-out) with a teal
 * title bar and a grey footer holding Cancel / Save.
 */

export const SW_TEAL = "#5bc5a7";

/**
 * Design tokens for the OpenSplit screens. Splitwise's own teal (#5bc5a7),
 * orange (#ff652f) and grey (#999) are 2.1–2.9:1 on white, below the WCAG AA
 * 4.5:1 for text, so text and filled controls use deeper shades; the light
 * Splitwise teal stays for tints and hovers.
 */
export const SW_TOKENS = {
  "--sw-teal": "#1f8a6d", // filled buttons, header, active states (white text 4.3:1)
  "--sw-orange": "#d0471b", // orange buttons (white text 4.6:1)
  "--sw-pos": "#1a7f63", // "you are owed" text (4.9:1)
  "--sw-neg": "#c4441a", // "you owe" text (5.0:1)
  "--sw-muted": "#767676", // secondary text (4.5:1)
  "--sw-link": "#0a6fa3", // links (5.3:1)
} as React.CSSProperties;

/** Global bits for the OpenSplit root: keyboard focus ring and aligned digits. */
export const SW_GLOBAL_CSS = `
.sw-root { font-variant-numeric: tabular-nums; }
.sw-root :where(button, a, input, select, textarea, [tabindex]):focus-visible {
  outline: 2px solid var(--sw-teal);
  outline-offset: 2px;
  border-radius: 4px;
}
`;
export const SW_ORANGE = "#ff652f";

export const SW_BTN =
  "inline-flex items-center justify-center rounded-[4px] border px-3.5 py-[6px] text-[14px] font-bold leading-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_1px_2px_rgba(0,0,0,0.05)] transition-[filter,background-color] hover:brightness-95 active:brightness-90 active:shadow-[inset_0_2px_4px_rgba(0,0,0,0.15)] disabled:opacity-60";
export const SW_BTN_ORANGE = "border-[var(--sw-orange)] bg-[var(--sw-orange)] text-white";
export const SW_BTN_TEAL = "border-[var(--sw-teal)] bg-[var(--sw-teal)] text-white";
export const SW_BTN_GREY =
  "border-[#ccc] border-b-[#b3b3b3] bg-[linear-gradient(#fff,#e6e6e6)] text-[#333] font-normal";

/** A bordered "pill" link-button used inline in sentences: "Paid by [you] and split [equally]". */
export const SW_PILL =
  "mx-0.5 inline-flex items-center rounded-full border border-[#ccc] bg-[#f6f6f6] px-2.5 py-[1px] text-[14px] font-bold text-[var(--sw-pos)] transition-colors hover:bg-[#eee]";

export function SwModal({
  open,
  onClose,
  title,
  width = 420,
  footer,
  side,
  formId,
  saveLabel = "Save",
  children,
}: {
  /** When set, phones get a full-page layout with "Cancel · title · Save" in the bar (Splitwise app). */
  formId?: string;
  saveLabel?: string;
  open: boolean;
  onClose: () => void;
  title: string;
  width?: number;
  footer?: React.ReactNode;
  /** Optional second panel docked to the right (Splitwise "Choose payer" / "Split options"). */
  side?: React.ReactNode;
  children: React.ReactNode;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[70] overflow-y-auto text-[#333]"
          style={{ fontFamily: "Lato, 'Helvetica Neue', Helvetica, Arial, sans-serif", colorScheme: "light" }}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.5 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15, ease: "linear" }}
            onClick={onClose}
            className="fixed inset-0 bg-black"
          />
          <div className="pointer-events-none relative flex min-h-full items-start justify-center sm:px-4 sm:pt-[8vh]">
            <motion.div
              initial={{ opacity: 0, y: "-25%" }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: "-25%" }}
              transition={{ duration: 0.3, ease: "easeOut" }}
              className="pointer-events-auto flex w-full flex-col items-stretch gap-3 sm:w-auto sm:flex-row sm:items-start"
            >
              <div
                className="flex min-h-dvh w-full flex-col overflow-hidden bg-white shadow-[0_3px_7px_rgba(0,0,0,0.3)] sm:min-h-0 sm:rounded-[6px] sm:border sm:border-black/30"
              >
                <div style={{ width: "min(100vw, " + width + "px)" }} className="flex flex-1 flex-col max-sm:!w-full">
                  <div className="flex items-center justify-between bg-[var(--sw-teal)] px-4 py-[9px] pt-[max(9px,env(safe-area-inset-top))] text-white">
                    {formId && (
                      <button type="button" onClick={onClose} className="text-[15px] sm:hidden">
                        Cancel
                      </button>
                    )}
                    <h3 className="text-[18px] font-bold leading-6">{title}</h3>
                    {formId && (
                      <button type="submit" form={formId} className="text-[15px] font-bold sm:hidden">
                        {saveLabel}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onClose}
                      aria-label="Close"
                      className={cn("text-white/80 transition-colors hover:text-white", formId && "max-sm:hidden")}
                    >
                      <X className="h-5 w-5 stroke-[3]" />
                    </button>
                  </div>
                  <div className="flex-1">{children}</div>
                  {footer && (
                    <div
                      className={cn(
                        "flex justify-end gap-1.5 border-t border-[#ddd] bg-[#f5f5f5] px-4 py-3 shadow-[inset_0_1px_0_#fff]",
                        formId && "max-sm:hidden",
                      )}
                    >
                      {footer}
                    </div>
                  )}
                </div>
              </div>
              <AnimatePresence>
                {side && (
                  <motion.div
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -20 }}
                    transition={{ duration: 0.2, ease: "easeOut" }}
                    className="fixed inset-x-0 bottom-0 z-10 max-h-[70dvh] overflow-y-auto rounded-t-[6px] bg-white shadow-[0_-3px_12px_rgba(0,0,0,0.3)] sm:static sm:max-h-none sm:w-[300px] sm:rounded-[6px] sm:border sm:border-black/30 sm:shadow-[0_3px_7px_rgba(0,0,0,0.3)]"
                  >
                    {side}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          </div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function SwSidePanel({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center justify-between bg-[var(--sw-teal)] px-4 py-[9px] text-white">
        <h3 className="text-[18px] font-bold leading-6">{title}</h3>
        <button type="button" onClick={onClose} aria-label="Close" className="text-white/80 hover:text-white">
          <X className="h-5 w-5 stroke-[3]" />
        </button>
      </div>
      {children}
    </div>
  );
}

export function SwAvatar({ name, color, size = 32, className }: { name: string; color: string; size?: number; className?: string }) {
  return (
    <span
      className={cn("flex shrink-0 items-center justify-center rounded-full font-bold text-white", className)}
      style={{ width: size, height: size, backgroundColor: color, fontSize: Math.round(size * 0.4) }}
    >
      {name.replace(/\s*\(You\)$/, "").slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Underlined, borderless Splitwise text input. */
export const SW_INPUT =
  "w-full border-0 border-b border-dashed border-[#ccc] bg-transparent px-0.5 py-1 text-[#333] outline-none placeholder:text-[var(--sw-muted)] focus:border-solid focus:border-[#5bc5a7]";
