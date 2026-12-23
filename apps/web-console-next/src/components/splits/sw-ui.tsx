"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatCents } from "@/lib/splits-format";
import { PatternAvatar } from "./kit";

/**
 * Splitwise look primitives. Splitwise's web modals are Bootstrap 2 modals:
 * a black 50% backdrop that fades in, and a white, barely rounded box that
 * slides down from above (translateY -25% → 0, 300ms ease-out) with a teal
 * title bar and a grey footer holding Cancel / Save.
 */

export const SW_TEAL = "#5bc5a7";

/**
 * Design tokens for the SplitEco screens. Splitwise's own teal (#5bc5a7),
 * orange (#ff652f) and grey (#999) are 2.1–2.9:1 on white, below the WCAG AA
 * 4.5:1 for text, so text and filled controls use deeper shades; the light
 * Splitwise teal stays for tints and hovers.
 */
/**
 * Global styles for the SplitEco root: colour tokens (light + dark), keyboard
 * focus ring and aligned digits. Values live here, not inline, so the dark
 * media query can override them.
 */
export const SW_GLOBAL_CSS = `
.sw-root {
  color-scheme: light;
  --sw-teal: #1f8a6d;     /* filled buttons, header, active (white text 4.3:1) */
  --sw-orange: #d0471b;   /* orange buttons (white text 4.6:1) */
  --sw-pos: #1a7f63;      /* "you are owed" text (4.9:1) */
  --sw-neg: #c4441a;      /* "you owe" text (5.0:1) */
  --sw-muted: #767676;    /* secondary text (4.5:1) */
  --sw-link: #0a6fa3;
  --sw-fg: #333333;
  --sw-fg-2: #555555;
  --sw-bg: #ffffff;
  --sw-bg-2: #f6f6f6;
  --sw-bg-3: #eeeeee;
  --sw-line: #e3e3e3;
  --sw-line-strong: #c4c4c4;
  --sw-tint: #e8f7f2;
  --sw-btn-grey: linear-gradient(#ffffff, #e9e9e9);
  --sw-note-bg: #fcf8e3; --sw-note-fg: #7a5d2b;
  --sw-err-bg: #fbeaea; --sw-err-line: #eed3d7; --sw-err-fg: #a93c3a;
  --sw-ok-bg: #dff0d8; --sw-ok-line: #d6e9c6; --sw-ok-fg: #2f6b30;
  /* MB-10: iOS "liquid glass" chrome (only used under html[data-shell="ios"]). */
  --sw-glass-bg: rgba(255, 255, 255, 0.56);
  --sw-glass-edge: rgba(0, 0, 0, 0.07);
  --sw-glass-hi: rgba(255, 255, 255, 0.95);
  --sw-glass-shadow: rgba(0, 0, 0, 0.14);
  --sw-glass-pill: rgba(0, 0, 0, 0.065);
  /* CH-2 charts. Heat: one hue, more is darker. Categories: a fixed colour per
     category in ring order, checked for colour-blind separation between neighbours. */
  --sw-heat-1: #c5eadf; --sw-heat-2: #7fd0b8; --sw-heat-3: #2fa482; --sw-heat-4: #14634e;
  --sw-cat-transport: #257de0; --sw-cat-food: #f47230; --sw-cat-groceries: #00b894;
  --sw-cat-utilities: #f2a600; --sw-cat-entertainment: #ee7fac; --sw-cat-lodging: #008a17;
  --sw-cat-general: #8a8f94;
  font-variant-numeric: tabular-nums;
  background: var(--sw-bg);
  color: var(--sw-fg);
}
@media (prefers-color-scheme: dark) {
  .sw-root:not([data-theme="light"]) {
    color-scheme: dark;
    --sw-teal: #1f8a6d;
    --sw-orange: #c8451c;
    --sw-pos: #4fcfa8;
    --sw-neg: #ff8a5c;
    --sw-muted: #9a9a9a;
    --sw-link: #5ab4e6;
    --sw-fg: #e8e8e8;
    --sw-fg-2: #c2c2c2;
    --sw-bg: #17191a;
    --sw-bg-2: #202324;
    --sw-bg-3: #2a2d2e;
    --sw-line: #2f3334;
    --sw-line-strong: #474c4e;
    --sw-tint: #173b31;
    --sw-btn-grey: linear-gradient(#2c3031, #232627);
    --sw-note-bg: #3a3320; --sw-note-fg: #e6d39a;
    --sw-err-bg: #3b2222; --sw-err-line: #5a2f2f; --sw-err-fg: #ff9b98;
    --sw-ok-bg: #1e3522; --sw-ok-line: #2c4a30; --sw-ok-fg: #9fdca5;
    --sw-glass-bg: rgba(44, 48, 50, 0.52);
    --sw-glass-edge: rgba(255, 255, 255, 0.12);
    --sw-glass-hi: rgba(255, 255, 255, 0.16);
    --sw-glass-shadow: rgba(0, 0, 0, 0.55);
    --sw-glass-pill: rgba(255, 255, 255, 0.11);
    --sw-heat-1: #235c4b; --sw-heat-2: #1f7a60; --sw-heat-3: #35b18c; --sw-heat-4: #8be6c8;
    --sw-cat-transport: #338ced; --sw-cat-food: #e76624; --sw-cat-groceries: #00a888;
    --sw-cat-utilities: #d28e05; --sw-cat-entertainment: #e24d8b; --sw-cat-lodging: #0aac23;
    --sw-cat-general: #8a8f94;
  }
}
.sw-root[data-theme="dark"] {
    color-scheme: dark;
    --sw-teal: #1f8a6d;
    --sw-orange: #c8451c;
    --sw-pos: #4fcfa8;
    --sw-neg: #ff8a5c;
    --sw-muted: #9a9a9a;
    --sw-link: #5ab4e6;
    --sw-fg: #e8e8e8;
    --sw-fg-2: #c2c2c2;
    --sw-bg: #17191a;
    --sw-bg-2: #202324;
    --sw-bg-3: #2a2d2e;
    --sw-line: #2f3334;
    --sw-line-strong: #474c4e;
    --sw-tint: #173b31;
    --sw-btn-grey: linear-gradient(#2c3031, #232627);
    --sw-note-bg: #3a3320; --sw-note-fg: #e6d39a;
    --sw-err-bg: #3b2222; --sw-err-line: #5a2f2f; --sw-err-fg: #ff9b98;
    --sw-ok-bg: #1e3522; --sw-ok-line: #2c4a30; --sw-ok-fg: #9fdca5;
    --sw-glass-bg: rgba(44, 48, 50, 0.52);
    --sw-glass-edge: rgba(255, 255, 255, 0.12);
    --sw-glass-hi: rgba(255, 255, 255, 0.16);
    --sw-glass-shadow: rgba(0, 0, 0, 0.55);
    --sw-glass-pill: rgba(255, 255, 255, 0.11);
    --sw-heat-1: #235c4b; --sw-heat-2: #1f7a60; --sw-heat-3: #35b18c; --sw-heat-4: #8be6c8;
    --sw-cat-transport: #338ced; --sw-cat-food: #e76624; --sw-cat-groceries: #00a888;
    --sw-cat-utilities: #d28e05; --sw-cat-entertainment: #e24d8b; --sw-cat-lodging: #0aac23;
    --sw-cat-general: #8a8f94;
}
/*
 * MB-10: inside the iOS app (html[data-shell="ios"], set by SessionProvider),
 * the floating tab bar and the round header buttons are frosted "liquid
 * glass", like iOS's own: the page shows through, blurred and brightened, with
 * a lit top edge. Browsers and the Android app keep the solid look.
 */
html[data-shell="ios"] .sw-glass {
  background: var(--sw-glass-bg, rgba(255, 255, 255, 0.56));
  -webkit-backdrop-filter: blur(24px) saturate(180%);
  backdrop-filter: blur(24px) saturate(180%);
  border: 0.5px solid var(--sw-glass-edge, rgba(0, 0, 0, 0.07));
  box-shadow: inset 0 1px 0 var(--sw-glass-hi, rgba(255, 255, 255, 0.95)), 0 8px 28px var(--sw-glass-shadow, rgba(0, 0, 0, 0.14));
  transition: transform 160ms cubic-bezier(0.2, 0.9, 0.3, 1.3), filter 160ms;
}
html[data-shell="ios"] button.sw-glass:active { transform: scale(0.94); filter: none; }
/* The list scrolls under the glass bar instead of fading out above it. */
html[data-shell="ios"] .sw-nav-fade { display: none; }
/* The selected tab sits in its own lighter glass pill. */
html[data-shell="ios"] .sw-glass-tab { border-radius: 20px; padding-top: 6px; padding-bottom: 6px; margin: 0 2px; transition: background-color 200ms; }
html[data-shell="ios"] .sw-glass-tab[aria-current="page"] { background: var(--sw-glass-pill, rgba(0, 0, 0, 0.065)); }
html[data-shell="ios"] .sw-glass-tab:active { transform: scale(0.94); }
/* Add: tinted glass, teal shining through. */
html[data-shell="ios"] .sw-glass-add {
  background: rgba(31, 138, 109, 0.86);
  -webkit-backdrop-filter: blur(18px) saturate(180%);
  backdrop-filter: blur(18px) saturate(180%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.45), inset 0 -1px 0 rgba(0, 0, 0, 0.12), 0 6px 18px rgba(31, 138, 109, 0.45);
  transition: transform 160ms cubic-bezier(0.2, 0.9, 0.3, 1.3);
}
html[data-shell="ios"] .sw-glass-add:active { transform: scale(0.9); }
/* The iPhone's accessibility settings win over the glass: solid bars when
   Reduce Transparency or Increase Contrast is on, no bounce with Reduce Motion. */
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
  html[data-shell="ios"] .sw-glass {
    background: var(--sw-bg-2, #f6f6f6);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
    border-color: var(--sw-line-strong, #c4c4c4);
  }
  html[data-shell="ios"] .sw-glass-add { background: var(--sw-teal, #1f8a6d); -webkit-backdrop-filter: none; backdrop-filter: none; }
  html[data-shell="ios"] .sw-nav-fade { display: block; }
}
@media (prefers-reduced-motion: reduce) {
  html[data-shell="ios"] :is(.sw-glass, .sw-glass-add, .sw-glass-tab):active { transform: none; }
}
/* Text fields show focus with their own underline/border colour; everything else gets a ring. */
.sw-root :where(input, textarea, select):focus,
.sw-root :where(input, textarea, select):focus-visible {
  outline: none;
}
/* Native feel on phones: no grey tap flash, no 300ms delay, no rubber-band
   on the shell, momentum scrolling, and a quick press-down on anything tappable. */
.sw-root { -webkit-tap-highlight-color: transparent; overscroll-behavior: none; -webkit-font-smoothing: antialiased; }
.sw-root :where(button, a, label, [role="button"]) { touch-action: pan-x pan-y; -webkit-user-select: none; user-select: none; }
.sw-root :where(button, [role="button"]):not(:disabled) { transition: transform 120ms ease, opacity 120ms ease, background-color 150ms ease; }
@media (hover: none) {
  .sw-root :where(button, [role="button"]):not(:disabled):active { transform: scale(0.97); }
}
/* System type, like the Splitwise apps: iOS uses semibold, not heavy bold;
   text sizes follow the iOS scale (13 caption · 15 subhead · 17 body). */
.sw-root { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif; text-rendering: optimizeLegibility; letter-spacing: -0.01em; }
.sw-root :where(.font-bold, strong, b, h1, h2, h3) { font-weight: 600; }
:where(.sw-root) :where(input, textarea, select, button) { font-family: inherit; letter-spacing: inherit; }
.sw-root .overflow-y-auto { -webkit-overflow-scrolling: touch; overscroll-behavior-y: contain; }
@keyframes swCalmDot {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}
.sw-root .sw-calm-dot {
  animation: swCalmDot 3.6s ease-in-out infinite;
}
@media (prefers-reduced-motion: reduce) {
  .sw-root :where(button, [role="button"]):active { transform: none; }
  .sw-root .sw-calm-dot { animation: none; }
}
.sw-root :where(button, a, [tabindex]):focus-visible {
  outline: 2px solid var(--sw-teal);
  outline-offset: 2px;
  border-radius: 4px;
}
`;
export const SW_ORANGE = "#ff652f";

export const SW_BTN =
  "inline-flex items-center justify-center rounded-[4px] border px-3.5 py-[6px] text-[15px] font-bold leading-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_1px_2px_rgba(0,0,0,0.05)] transition-[filter,background-color] hover:brightness-95 active:brightness-90 active:shadow-[inset_0_2px_4px_rgba(0,0,0,0.15)] disabled:opacity-60";
export const SW_BTN_ORANGE = "border-[var(--sw-orange)] bg-[var(--sw-orange)] text-white";
export const SW_BTN_TEAL = "border-[var(--sw-teal)] bg-[var(--sw-teal)] text-white";
export const SW_BTN_GREY =
  "border-[var(--sw-line-strong)] border-b-[var(--sw-line-strong)] bg-[var(--sw-btn-grey)] text-[var(--sw-fg)] font-normal";

/** A bordered "pill" link-button used inline in sentences: "Paid by [you] and split [equally]". */
export const SW_PILL =
  "mx-0.5 inline-flex items-center rounded-full border border-[var(--sw-line-strong)] bg-[var(--sw-bg-2)] px-2.5 py-[1px] text-[15px] font-bold text-[var(--sw-pos)] transition-colors hover:bg-[var(--sw-bg-3)]";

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
          className="fixed inset-0 z-[70] overflow-y-auto text-[var(--sw-fg)]"
          style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif' }}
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
                className="flex min-h-dvh w-full flex-col overflow-hidden bg-[var(--sw-bg)] shadow-[0_3px_7px_rgba(0,0,0,0.3)] sm:min-h-0 sm:rounded-[6px] sm:border sm:border-black/30"
              >
                <div style={{ width: "min(100vw, " + width + "px)" }} className="flex flex-1 flex-col max-sm:!w-full">
                  <div className="flex items-center justify-between bg-[var(--sw-teal)] px-4 py-[9px] pt-[max(9px,env(safe-area-inset-top))] text-white">
                    {formId && (
                      <button type="button" onClick={onClose} className="text-[17px] sm:hidden">
                        Cancel
                      </button>
                    )}
                    <h3 className="text-[20px] font-bold leading-6">{title}</h3>
                    {formId && (
                      <button type="submit" form={formId} className="text-[17px] font-bold sm:hidden">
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
                        "flex justify-end gap-1.5 border-t border-[var(--sw-line)] bg-[var(--sw-bg-2)] px-4 py-3 shadow-none",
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
                    className="fixed inset-x-0 bottom-0 z-10 max-h-[70dvh] overflow-y-auto rounded-t-[6px] bg-[var(--sw-bg)] shadow-[0_-3px_12px_rgba(0,0,0,0.3)] sm:static sm:max-h-none sm:w-[300px] sm:rounded-[6px] sm:border sm:border-black/30 sm:shadow-[0_3px_7px_rgba(0,0,0,0.3)]"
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
        <h3 className="text-[20px] font-bold leading-6">{title}</h3>
        <button type="button" onClick={onClose} aria-label="Close" className="text-white/80 hover:text-white">
          <X className="h-5 w-5 stroke-[3]" />
        </button>
      </div>
      {children}
    </div>
  );
}

export function SwAvatar({
  name,
  color,
  size = 32,
  className,
  seed,
}: {
  name: string;
  color: string;
  size?: number;
  className?: string;
  seed?: string;
}) {
  return <PatternAvatar seed={seed ?? name} color={color} size={size} className={className} />;
}

/** Underlined, borderless Splitwise text input. */
export const SW_INPUT =
  "w-full border-0 border-b border-dashed border-[var(--sw-line-strong)] bg-transparent px-0.5 py-1 text-[var(--sw-fg)] outline-none placeholder:text-[var(--sw-muted)] focus:border-solid focus:border-[var(--sw-teal)]";

// ── Kit: small shared pieces so screens stop re-spelling the same markup ────

/** Money with the sign baked into colour: positive = owed to you, negative = you owe. */
export function Amount({
  cents,
  currency,
  tone = "auto",
  className,
}: {
  cents: number;
  currency: string;
  tone?: "auto" | "pos" | "neg" | "plain";
  className?: string;
}) {
  const t = tone === "auto" ? (cents > 0 ? "pos" : cents < 0 ? "neg" : "plain") : tone;
  return (
    <span
      className={cn(
        "font-bold tabular-nums",
        t === "pos" && "text-[var(--sw-pos)]",
        t === "neg" && "text-[var(--sw-neg)]",
        className,
      )}
    >
      {formatCents(Math.abs(cents), currency)}
    </span>
  );
}

/** "Rahul owes you $20" / "You owe Rahul $20" from a signed balance (positive = they owe you). */
export function BalanceLine({
  name,
  cents,
  currency,
  suffix,
  className,
}: {
  name: string;
  cents: number;
  currency: string;
  suffix?: React.ReactNode;
  className?: string;
}) {
  return (
    <p className={cn("text-[15px]", className)}>
      {cents > 0 ? `${name} owes you ` : `You owe ${name} `}
      <Amount cents={cents} currency={currency} />
      {suffix}
    </p>
  );
}

/** The app's pill/chip button (group & friend page action row). */
export function Chip({
  children,
  onClick,
  active,
  variant = "plain",
  className,
}: {
  children: React.ReactNode;
  onClick: () => void;
  active?: boolean;
  variant?: "plain" | "primary" | "danger";
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "shrink-0 rounded-[6px] border px-4 py-2 text-[15px] font-bold shadow-[0_1px_2px_rgba(0,0,0,0.08)] transition-colors",
        variant === "primary" && "border-[var(--sw-orange)] bg-[var(--sw-orange)] text-white",
        variant === "plain" &&
          (active
            ? "border-[var(--sw-teal)] bg-[var(--sw-tint)] text-[var(--sw-pos)]"
            : "border-[var(--sw-line)] bg-[var(--sw-bg)] text-[var(--sw-fg)]"),
        variant === "danger" && "border-[var(--sw-line)] bg-[var(--sw-bg)] text-[var(--sw-err-fg)]",
        className,
      )}
    >
      {children}
    </button>
  );
}
