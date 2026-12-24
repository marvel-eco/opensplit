"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { APP_BACKGROUND } from "@/lib/app-theme";
import { cn } from "@/lib/cn";
import { personTintTokens } from "@/lib/person-avatar";
import { formatCents } from "@/lib/splits-format";
import { PatternAvatar } from "./kit";

/**
 * SplitEco's shared look: the modal, the buttons and the colour tokens.
 *
 * Colours (epic own-look, OL-3) are black and amber, with green and red kept
 * for money. Amber is never text on white, where it fails contrast: it is a
 * fill with dark content on it, or the darker accent when it has to be text.
 * Each token is a role, and every text pair is at least 4.5:1.
 */
/** Gray's values for the tokens below: what dark means unless Black is chosen. */
const GRAY_TOKENS = `
  ${personTintTokens("dark")}
  color-scheme: dark;
  --sw-main: #d9b04a;
  --sw-on-main: #14161a;
  --sw-accent: #e3c25e;
  --sw-mark: #ededed;
  --sw-accent-fill: #2e2f33; --sw-on-accent-fill: #ededed;
  --sw-pos: #86c49a;
  --sw-neg: #e8908a;
  --sw-muted: #a0a0a0;
  --sw-link: #e3c25e;
  --sw-fg: #ededed;
  --sw-fg-2: #c6c6c6;
  --sw-bg: ${APP_BACKGROUND.gray};
  --sw-bg-2: #232427;
  --sw-bg-3: #2e2f33;
  --sw-line: #343539;
  --sw-line-strong: #525359;
  --sw-tint: #292a2e;
  --sw-btn-grey: linear-gradient(#2c3031, #232627);
  --sw-note-bg: #3a3320; --sw-note-fg: #e6d39a;
  --sw-err-bg: #3b2222; --sw-err-line: #5a2f2f; --sw-err-fg: #ff9b98;
  --sw-ok-bg: #1e3522; --sw-ok-line: #2c4a30; --sw-ok-fg: #9fdca5;
  --sw-glass-bg: rgba(44, 48, 50, 0.52);
  --sw-glass-edge: rgba(255, 255, 255, 0.12);
  --sw-glass-hi: rgba(255, 255, 255, 0.16);
  --sw-glass-shadow: rgba(0, 0, 0, 0.55);
  --sw-glass-pill: rgba(255, 255, 255, 0.11);
  --sw-cat-transport: #338ced; --sw-cat-food: #e76624; --sw-cat-groceries: #00a888;
  --sw-cat-utilities: #d28e05; --sw-cat-entertainment: #e24d8b; --sw-cat-lodging: #0aac23;
  --sw-cat-general: #8a8f94;
`;

/** Black (OL-19) is Gray with a pitch-black page, and cards just light enough to stand out on it. */
const BLACK_TOKENS = `
  --sw-accent-fill: #232326;
  --sw-bg: ${APP_BACKGROUND.black};
  --sw-bg-2: #141416;
  --sw-bg-3: #232326;
  --sw-line: #2a2a2d;
  --sw-line-strong: #4c4c51;
  --sw-tint: #1b1b1e;
  --sw-glass-bg: rgba(26, 26, 28, 0.6);
`;

/**
 * Global styles for the SplitEco root: colour tokens (light + dark), keyboard
 * focus ring and aligned digits. Values live here, not inline, so the dark
 * media query can override them.
 */
export const SW_GLOBAL_CSS = `
.sw-root {
  color-scheme: light;
  /* A person without a photo: initials on one of these (lib/person-avatar.ts). */
  ${personTintTokens("light")}
  --sw-main: #d9b04a;     /* filled buttons: gold, dark text on it; the flat colour for borders and hovers */
  /* The sheen that makes it read as gold and not yellow: light to dark across the button. Dark text is 5.5:1 on its darkest end. */
  --sw-main-sheen: linear-gradient(160deg, #f6e3a1 0%, #e2bd55 38%, #c99a2e 72%, #b5852a 100%);
  --sw-on-main: #14161a;
  --sw-accent: #7a5a14;   /* accent text, links, selected borders, focus ring (6.3:1) */
  --sw-mark: #14161a;     /* accent marks without text: bars, dots, switches, chart lines (3.4:1) */
  --sw-accent-fill: #e9ebef; --sw-on-accent-fill: #14161a;
  --sw-teal: var(--sw-main); --sw-orange: var(--sw-main); /* old names, for code written before OL-3 */
  --sw-pos: #1e7a34;      /* "you are owed" text (5.4:1) */
  --sw-neg: #b3261e;      /* "you owe" text (6.5:1) */
  --sw-muted: #5b6270;    /* secondary text (6.1:1) */
  --sw-link: #7a5a14;
  --sw-fg: #14161a;
  --sw-fg-2: #3f4550;
  --sw-bg: #ffffff;
  --sw-bg-2: #f4f5f7;
  --sw-bg-3: #e9ebef;
  --sw-line: #e4e6ea;
  --sw-line-strong: #c5c9d0;
  --sw-tint: #eef0f3;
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
  /* CH-2 charts. A fixed colour per
     category in ring order, checked for colour-blind separation between neighbours. */
  --sw-cat-transport: #257de0; --sw-cat-food: #f47230; --sw-cat-groceries: #00b894;
  --sw-cat-utilities: #f2a600; --sw-cat-entertainment: #ee7fac; --sw-cat-lodging: #008a17;
  --sw-cat-general: #8a8f94;
  font-variant-numeric: tabular-nums;
  background: var(--sw-bg);
  color: var(--sw-fg);
}
/* Gray and Black: the choice on the root itself, else the one on <html data-sw-theme> (lib/app-theme.ts, set before the first paint), else the phone's. */
@media (prefers-color-scheme: dark) {
  html:not([data-sw-theme="light"]) .sw-root:not([data-theme="light"]) {${GRAY_TOKENS}}
}
html:is([data-sw-theme="dark"], [data-sw-theme="black"]) .sw-root:not([data-theme="light"]),
.sw-root:is([data-theme="dark"], [data-theme="black"]) {${GRAY_TOKENS}}
/* Last, and as specific as the rules above, so it wins on a dark phone too. */
html[data-sw-theme="black"] .sw-root:not([data-theme="light"]),
html .sw-root.sw-root[data-theme="black"] {${BLACK_TOKENS}}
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
  html[data-shell="ios"] .sw-glass-add { background: var(--sw-main, #14161a); -webkit-backdrop-filter: none; backdrop-filter: none; }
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
/* OL-14: Add glides between its label and its plus. After the rule above, which would win otherwise. */
.sw-root .sw-add:not(:disabled) { transition: width 300ms cubic-bezier(0.2, 0, 0, 1), transform 120ms; }
@media (hover: none) {
  .sw-root :where(button, [role="button"]):not(:disabled):active { transform: scale(0.97); }
}
/* System type, like the Splitwise apps: iOS uses semibold, not heavy bold;
   text sizes follow the iOS scale (13 caption · 15 subhead · 17 body). */
.sw-root { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif; text-rendering: optimizeLegibility; letter-spacing: -0.01em; }
.sw-root :where(.font-bold, strong, b, h1, h2, h3) { font-weight: 600; }
:where(.sw-root) :where(input, textarea, select, button) { font-family: inherit; letter-spacing: inherit; }
/* No -webkit-overflow-scrolling here: iOS has scrolled with momentum without it since 13, and with it every
   scroller traps the z-index of what is inside, so a full-screen page opened there is painted under later chips (OL-15). */
.sw-root .overflow-y-auto { overscroll-behavior-y: contain; }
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
/* Gold is for filled main buttons (Save, the tick, Add, Record): they wear the sheen. Small buttons are outlined, and marks, tints and icons are plain. */
.sw-root [class~="bg-[var(--sw-main)]"],
.sw-root .sw-status-primary { background-image: var(--sw-main-sheen); }
.sw-root :where(button, a, [tabindex]):focus-visible {
  outline: 2px solid var(--sw-accent);
  outline-offset: 2px;
  border-radius: 4px;
}
`;

export const SW_BTN =
  "inline-flex items-center justify-center rounded-[4px] border px-3.5 py-[6px] text-[15px] font-bold leading-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_1px_2px_rgba(0,0,0,0.05)] transition-[filter,background-color] hover:brightness-95 active:brightness-90 active:shadow-[inset_0_2px_4px_rgba(0,0,0,0.15)] disabled:opacity-60";
export const SW_BTN_MAIN = "border-[var(--sw-main)] bg-[var(--sw-main)] text-[var(--sw-on-main)]";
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
                  <div className="flex items-center justify-between bg-[var(--sw-main)] px-4 py-[9px] pt-[max(9px,env(safe-area-inset-top))] text-[var(--sw-on-main)]">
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
                      className={cn("opacity-80 transition-opacity hover:opacity-100", formId && "max-sm:hidden")}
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
      <div className="flex items-center justify-between bg-[var(--sw-main)] px-4 py-[9px] text-[var(--sw-on-main)]">
        <h3 className="text-[20px] font-bold leading-6">{title}</h3>
        <button type="button" onClick={onClose} aria-label="Close" className="opacity-80 hover:opacity-100">
          <X className="h-5 w-5 stroke-[3]" />
        </button>
      </div>
      {children}
    </div>
  );
}

export function SwAvatar({
  name,
  size = 32,
  className,
  seed,
}: {
  name: string;
  size?: number;
  className?: string;
  /** The person's user id (their photo and tint go by it). */
  seed: string;
}) {
  return <PatternAvatar seed={seed} name={name} size={size} className={className} />;
}

/** Underlined, borderless Splitwise text input. */
export const SW_INPUT =
  "w-full border-0 border-b border-dashed border-[var(--sw-line-strong)] bg-transparent px-0.5 py-1 text-[var(--sw-fg)] outline-none placeholder:text-[var(--sw-muted)] focus:border-solid focus:border-[var(--sw-accent)]";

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
        variant === "primary" && "border-[var(--sw-main)] bg-[var(--sw-main)] text-[var(--sw-on-main)]",
        variant === "plain" &&
          (active
            ? "border-[var(--sw-accent)] bg-[var(--sw-tint)] text-[var(--sw-pos)]"
            : "border-[var(--sw-line)] bg-[var(--sw-bg)] text-[var(--sw-fg)]"),
        variant === "danger" && "border-[var(--sw-line)] bg-[var(--sw-bg)] text-[var(--sw-err-fg)]",
        className,
      )}
    >
      {children}
    </button>
  );
}
