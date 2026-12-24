"use client";

import * as React from "react";
import { AnimatePresence, motion, useDragControls } from "framer-motion";
import { X } from "lucide-react";
import { APP_BACKGROUND } from "@/lib/app-theme";
import { cn } from "@/lib/cn";
import { personTintTokens } from "@/lib/person-avatar";
import { formatCents } from "@/lib/splits-format";
import { PatternAvatar } from "./kit";

/**
 * SplitEco's shared look: the modal, the buttons and the colour tokens.
 *
 * Colours (epic own-look, OL-20) are black and white, with green and red kept
 * for money: main buttons are black on Light, and white on Gray and Black. The
 * amber is the logo's alone.
 * Each token is a role, and every text pair is at least 4.5:1.
 */
/** Gray's values for the tokens below: what dark means unless Black is chosen. */
const GRAY_TOKENS = `
  ${personTintTokens("dark")}
  color-scheme: dark;
  --sw-main: #ededed;
  --sw-on-main: #14161a;
  --sw-accent: #ededed;
  --sw-mark: #ededed;
  --sw-accent-fill: #2e2f33; --sw-on-accent-fill: #ededed;
  --sw-pos: #86c49a;
  --sw-neg: #e8908a;
  --sw-muted: #a0a0a0;
  --sw-link: #ededed;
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
  --sw-main: #ffffff;
  --sw-on-main: #000000;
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
  --sw-main: #14161a;     /* filled buttons: Save, the tick, Add, Record */
  --sw-on-main: #ffffff;
  --sw-accent: #14161a;   /* outlined buttons, selected borders, focus ring */
  --sw-mark: #14161a;     /* accent marks without text: bars, dots, switches, chart lines (3.4:1) */
  --sw-accent-fill: #e9ebef; --sw-on-accent-fill: #14161a;
  --sw-teal: var(--sw-main); --sw-orange: var(--sw-main); /* old names, for code written before OL-3 */
  --sw-pos: #1e7a34;      /* "you are owed" text (5.4:1) */
  --sw-neg: #b3261e;      /* "you owe" text (6.5:1) */
  --sw-muted: #5b6270;    /* secondary text (6.1:1) */
  --sw-link: #14161a;     /* underlined by the rule below, as it has no colour of its own */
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
/* Add keeps the app's main colour under the glass's lit edge. */
html[data-shell="ios"] .sw-glass-add {
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25), 0 6px 18px rgba(0, 0, 0, 0.22);
  transition: transform 160ms cubic-bezier(0.2, 0.9, 0.3, 1.3);
}
html[data-shell="ios"] .sw-glass-add:active { transform: scale(0.9); }
/*
 * OL-23: top-bar buttons as the device draws its own (html[data-look], set by
 * SessionProvider from lib/device-look.ts). iPhone: glass, with neighbours in
 * one capsule. Android: Material's bare 48px icons. Elsewhere: the round ones.
 */
.sw-back-android { display: none; }
html[data-look="android"] .sw-back-android { display: block; }
html[data-look="android"] .sw-back-ios { display: none; }
html[data-look="ios"] .sw-round, html[data-look="ios"] .sw-pill, html[data-look="ios"] .sw-actions {
  box-shadow: inset 0 0.5px 0 var(--sw-glass-hi), 0 1px 6px rgba(0, 0, 0, 0.1);
}
html[data-look="ios"] .sw-actions {
  gap: 0;
  border-radius: 999px;
  padding: 0 2px;
  background: var(--sw-bg-3);
  border: 0.5px solid var(--sw-glass-edge);
}
html[data-shell="ios"] .sw-actions {
  background: var(--sw-glass-bg);
  -webkit-backdrop-filter: blur(24px) saturate(180%);
  backdrop-filter: blur(24px) saturate(180%);
}
html[data-look="ios"] .sw-actions .sw-round {
  background: none;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  border: 0;
  box-shadow: none;
}
html[data-look="ios"] .sw-actions .sw-round:active { background: var(--sw-glass-pill); }
html[data-look] .sw-actions .sw-badge { right: 1px; top: 1px; }
html[data-look="android"] .sw-actions { gap: 0; margin-right: -8px; }
html[data-look="android"] .sw-round { height: 48px; background: none; box-shadow: none; }
html[data-look="android"] .sw-round:not([class~="w-auto"]) { width: 48px; }
html[data-look="android"] .sw-round:is([aria-label="Back"], [aria-label="Close"], [aria-label="Cancel"]) { margin-left: -12px; }
html[data-look="android"] .sw-round:active { background: var(--sw-bg-3); filter: none; }
html[data-look="android"] .sw-pill { box-shadow: none; }
/* A ready tick, Save or Done is the main button, whatever the bar is made of. */
html[data-look] .sw-round[class~="bg-[var(--sw-main)]"] { background: var(--sw-main); color: var(--sw-on-main); -webkit-backdrop-filter: none; backdrop-filter: none; }
/* The iPhone's accessibility settings win over the glass: solid bars when
   Reduce Transparency or Increase Contrast is on, no bounce with Reduce Motion. */
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
  html[data-shell="ios"] :is(.sw-glass, .sw-actions) {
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
/* Links are the text's own colour, so an underline marks them. Bold ones and the dashed "add" tile already stand out. */
.sw-root [class~="text-[var(--sw-link)]"]:not([class~="font-bold"], [class~="border-dashed"]) {
  text-decoration: underline;
  text-decoration-color: var(--sw-muted);
  text-underline-offset: 3px;
}
.sw-root :where(button, a, [tabindex]:not([tabindex="-1"])):focus-visible {
  outline: 2px solid var(--sw-accent);
  outline-offset: 2px;
}
`;

export const SW_BTN =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border px-4 py-1.5 text-[15px] font-semibold leading-5 transition-[transform,background-color,opacity] active:scale-[0.98] disabled:opacity-50";
export const SW_BTN_MAIN = "border-[var(--sw-main)] bg-[var(--sw-main)] text-[var(--sw-on-main)] hover:opacity-90";
export const SW_BTN_GREY = "border-[var(--sw-line-strong)] bg-transparent text-[var(--sw-fg)] hover:bg-[var(--sw-bg-2)]";

/** How much of the window the on-screen keyboard covers: a sheet sits above it. */
function useKeyboardInset(on: boolean): number {
  const [inset, setInset] = React.useState(0);
  React.useEffect(() => {
    const vv = window.visualViewport;
    if (!on || !vv) return;
    const read = () => setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    read();
    vv.addEventListener("resize", read);
    vv.addEventListener("scroll", read);
    return () => {
      vv.removeEventListener("resize", read);
      vv.removeEventListener("scroll", read);
      setInset(0);
    };
  }, [on]);
  return inset;
}

/**
 * A pop-up card (OL-21): on a phone a bottom sheet with a handle you can pull
 * down, on a wider window a centred card.
 */
export function SwModal({
  open,
  onClose,
  title,
  width = 420,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  width?: number;
  children: React.ReactNode;
}) {
  const keyboard = useKeyboardInset(open);
  const drag = useDragControls();
  const [phone, setPhone] = React.useState(false);
  const titleId = React.useId();
  React.useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const read = () => setPhone(mq.matches);
    read();
    mq.addEventListener("change", read);
    return () => mq.removeEventListener("change", read);
  }, []);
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
          className="fixed inset-0 z-[70] flex items-end justify-center text-[var(--sw-fg)] sm:items-center sm:p-6"
          style={{
            fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif',
            paddingBottom: keyboard || undefined,
          }}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/45"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            initial={phone ? { y: "100%" } : { opacity: 0, scale: 0.96 }}
            animate={phone ? { y: 0 } : { opacity: 1, scale: 1 }}
            exit={phone ? { y: "100%" } : { opacity: 0, scale: 0.98 }}
            transition={phone ? { type: "spring", stiffness: 420, damping: 40 } : { duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
            drag={phone ? "y" : false}
            dragControls={drag}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 1 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 600) onClose();
            }}
            style={phone ? {} : { maxWidth: width }}
            className="relative flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-[var(--sw-bg)] shadow-[0_-8px_40px_rgba(0,0,0,0.25)] sm:max-h-[84dvh] sm:rounded-[28px] sm:border sm:border-[var(--sw-line)] sm:shadow-[0_16px_48px_rgba(0,0,0,0.28)]"
          >
            <div onPointerDown={(e) => phone && drag.start(e)} className="shrink-0 touch-none sm:touch-auto">
              <span aria-hidden="true" className="mx-auto mt-2.5 block h-1 w-9 rounded-full bg-[var(--sw-line-strong)] sm:hidden" />
              <div className="flex items-center gap-3 px-5 pb-2 pt-3 sm:px-6 sm:pt-5">
                <h3 id={titleId} className="min-w-0 flex-1 text-[20px] font-bold leading-7">
                  {title}
                </h3>
                <button
                  type="button"
                  onClick={onClose}
                  onPointerDown={(e) => e.stopPropagation()}
                  aria-label="Close"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--sw-bg-3)]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain", keyboard ? "pb-3" : "pb-[max(16px,env(safe-area-inset-bottom))]")}>{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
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
        "shrink-0 rounded-2xl border px-4 py-2 text-[15px] font-bold shadow-[0_1px_2px_rgba(0,0,0,0.08)] transition-colors",
        variant === "primary" && "border-[var(--sw-main)] bg-[var(--sw-main)] text-[var(--sw-on-main)]",
        variant === "plain" &&
          (active
            ? "border-[var(--sw-accent)] bg-[var(--sw-tint)] text-[var(--sw-fg)]"
            : "border-[var(--sw-line)] bg-[var(--sw-bg)] text-[var(--sw-fg)]"),
        variant === "danger" && "border-[var(--sw-line)] bg-[var(--sw-bg)] text-[var(--sw-err-fg)]",
        className,
      )}
    >
      {children}
    </button>
  );
}
