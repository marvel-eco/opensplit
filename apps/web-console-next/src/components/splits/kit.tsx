"use client";

import * as React from "react";
import {
  BedDouble,
  Car,
  Clapperboard,
  ReceiptText,
  ShoppingCart,
  UtensilsCrossed,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { SplitExpenseCategory } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";

// ── Deterministic geometric patterns (avatars) ─────────────────────────────

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Shift a #rrggbb colour lighter (amt>0) or darker (amt<0). */
function shade(hex: string, amt: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? Number.parseInt(m[1]!, 16) : 0x1f8a6d;
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v + (amt > 0 ? (255 - v) * amt : v * amt))));
  const r = ch((n >> 16) & 255);
  const g = ch((n >> 8) & 255);
  const b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

/** Profile photos by user id; PatternAvatar shows one when its seed is in here. */
export const PersonPhotosContext = React.createContext<ReadonlyMap<string, string>>(new Map());

/** Photo URLs that failed to load this session, so we don't retry them on every render. */
const brokenPhotos = new Set<string>();

export function PatternAvatar({
  seed,
  color,
  size,
  className,
  label,
  photoUrl,
}: {
  seed: string;
  color: string;
  size: number;
  className?: string | undefined;
  /** Accessible name; omit when the name is printed beside it. */
  label?: string | undefined;
  /** Overrides the photo looked up by seed. */
  photoUrl?: string | null | undefined;
}) {
  const photos = React.useContext(PersonPhotosContext);
  const url = photoUrl ?? photos.get(seed) ?? null;
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null);
  if (url && failedUrl !== url && !brokenPhotos.has(url)) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt={label ?? ""}
        aria-hidden={label ? undefined : true}
        width={size}
        height={size}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => {
          brokenPhotos.add(url);
          setFailedUrl(url);
        }}
        className={cn("shrink-0 rounded-full bg-[var(--sw-bg-2)] object-cover", className)}
        style={{ width: size, height: size }}
      />
    );
  }
  const o = orb(seed, color);
  const gid = `o${hash(seed + color)}`;
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={cn("shrink-0 rounded-full", className)}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <defs>
        <linearGradient id={`${gid}a`} gradientTransform={`rotate(${o.angle} 0.5 0.5)`}>
          <stop offset="0" stopColor={o.from} />
          <stop offset="1" stopColor={o.to} />
        </linearGradient>
        <radialGradient id={`${gid}b`} cx={o.cx} cy={o.cy} r="0.55">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.5" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="50" fill={`url(#${gid}a)`} />
      <circle cx="50" cy="50" r="50" fill={`url(#${gid}b)`} />
    </svg>
  );
}

/**
 * A person's picture when they have no photo (OL-5): a soft gradient circle in
 * their own colour, with a glow whose place the seed decides, so two people
 * with the same colour still differ. The colour is taken a step towards grey
 * so a list of people sits quietly beside the rest of the app.
 */
function orb(seed: string, color: string) {
  const h = hash(seed);
  const base = mix(color, "#8a8f94", 0.2);
  return {
    from: shade(base, 0.34),
    to: shade(base, -0.3),
    angle: 20 + (h % 140),
    cx: (0.22 + ((h >>> 9) % 40) / 100).toFixed(2),
    cy: (0.18 + ((h >>> 15) % 30) / 100).toFixed(2),
  };
}

/** Blend two #rrggbb colours; `t` is how much of `b`. */
function mix(a: string, b: string, t: number): string {
  const p = (hex: string) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    const n = m ? Number.parseInt(m[1]!, 16) : 0x8a8f94;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
  };
  const x = p(a);
  const y = p(b);
  const c = (i: 0 | 1 | 2) => Math.round(x[i] + (y[i] - x[i]) * t);
  return `#${((c(0) << 16) | (c(1) << 8) | c(2)).toString(16).padStart(6, "0")}`;
}

// ── Category icons: a round disc in the category's own colour ────────────
// The colour is the one the Insights ring uses, so a category looks the same
// everywhere. The icon is dark on every one of them: white fails on the
// lighter colours, and dark passes 3:1 on all seven, light and dark.

const CATEGORY_TILE: Record<SplitExpenseCategory, { icon: LucideIcon; bg: string }> = {
  food: { icon: UtensilsCrossed, bg: "var(--sw-cat-food, #f47230)" },
  groceries: { icon: ShoppingCart, bg: "var(--sw-cat-groceries, #00b894)" },
  transport: { icon: Car, bg: "var(--sw-cat-transport, #257de0)" },
  lodging: { icon: BedDouble, bg: "var(--sw-cat-lodging, #008a17)" },
  utilities: { icon: Zap, bg: "var(--sw-cat-utilities, #f2a600)" },
  entertainment: { icon: Clapperboard, bg: "var(--sw-cat-entertainment, #ee7fac)" },
  general: { icon: ReceiptText, bg: "var(--sw-cat-general, #8a8f94)" },
};

export function CategoryTile({ category, size = 48 }: { category: SplitExpenseCategory; size?: number }) {
  const t = CATEGORY_TILE[category] ?? CATEGORY_TILE.general;
  const Icon = t.icon;
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full"
      style={{ width: size, height: size, background: t.bg, color: "#14161a" }}
      aria-hidden
    >
      <Icon style={{ width: size * 0.5, height: size * 0.5 }} strokeWidth={2} />
    </span>
  );
}

/** Round, raised icon button used in phone headers (🔍, ✕, ‹, ⚙). */
export const ROUND_BTN =
  "sw-glass flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--sw-bg-3)] text-[var(--sw-fg)] shadow-[0_1px_3px_rgba(0,0,0,0.3)] transition-[filter] hover:brightness-110 active:brightness-90";
/** Raised pill button (e.g. "Add friends"). */
export const PILL_BTN =
  "sw-glass flex h-10 shrink-0 items-center justify-center rounded-full bg-[var(--sw-bg-3)] px-4 text-[15px] font-bold text-[var(--sw-fg)] shadow-[0_1px_3px_rgba(0,0,0,0.3)] transition-[filter] hover:brightness-110 active:brightness-90";

/**
 * Avatar inside a balance ring: teal arc when they're owed, orange when they
 * owe, filled in proportion to `fraction` (0–1); grey full ring when settled.
 */
export function BalanceRing({
  seed,
  color,
  size,
  cents,
  fraction,
}: {
  seed: string;
  color: string;
  size: number;
  cents: number;
  fraction: number;
}) {
  const stroke = 4;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const f = cents === 0 ? 1 : Math.max(0.08, Math.min(1, fraction));
  const tone = cents > 0 ? "var(--sw-pos)" : cents < 0 ? "var(--sw-neg)" : "var(--sw-line-strong)";
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--sw-line)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${c * f} ${c}`}
          style={{ transition: "stroke-dasharray 600ms ease" }}
        />
      </svg>
      <span className="absolute inset-[6px]">
        <PatternAvatar seed={seed} color={color} size={size - 12} />
      </span>
    </span>
  );
}

/** The iOS-style switch track and knob (put inside a role="switch" button). */
export function SwitchKnob({ on, disabled }: { on: boolean; disabled?: boolean }) {
  return (
    <span
      aria-hidden
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? "bg-[var(--sw-mark)]" : "bg-[var(--sw-line-strong)]"} ${disabled ? "opacity-60" : ""}`}
    >
      <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
    </span>
  );
}

// ── Tappable names and tags ────────────────────────────────────────────────

/**
 * How a name or tag opens its page. The app provides it once; anything that
 * shows a person or a group wraps the text in <TapName>/<TapGroup> and gets the
 * same hit area, press state and focus ring everywhere.
 */
export interface OpenTargets {
  /** True when this user has a page to open (a friend, or you → Account). */
  canOpenPerson: (userId: string) => boolean;
  openPerson: (userId: string) => void;
  canOpenGroup: (groupId: string) => boolean;
  openGroup: (groupId: string) => void;
}

export const OpenTargetsContext = React.createContext<OpenTargets | null>(null);

/** Flat Splitwise look: no underline, a soft tint while pressed, a focus ring for keys. */
const TAP_CLS =
  "-mx-0.5 inline rounded-[3px] px-0.5 text-inherit [font:inherit] cursor-pointer hover:bg-[var(--sw-bg-3)] active:bg-[var(--sw-tint)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--sw-pos)]";

function Tap({ can, open, label, className, children }: { can: boolean; open: () => void; label: string; className?: string | undefined; children: React.ReactNode }) {
  if (!can) return <span className={className}>{children}</span>;
  return (
    <span
      role="link"
      tabIndex={0}
      aria-label={label}
      className={cn(TAP_CLS, className)}
      onClick={(e) => {
        // Names sit inside rows that open other things; the name wins.
        e.stopPropagation();
        open();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        open();
      }}
    >
      {children}
    </span>
  );
}

/** A person's name or avatar that opens their friend page (or Account if it's you). */
export function TapName({ userId, className, children }: { userId: string | null | undefined; className?: string; children: React.ReactNode }) {
  const t = React.useContext(OpenTargetsContext);
  const can = !!t && !!userId && t.canOpenPerson(userId);
  return (
    <Tap can={can} open={() => t!.openPerson(userId!)} label={`Open ${typeof children === "string" ? children : "person"}`} className={className}>
      {children}
    </Tap>
  );
}

/** A group's name or tag that opens the group. */
export function TapGroup({ groupId, className, children }: { groupId: string | null | undefined; className?: string; children: React.ReactNode }) {
  const t = React.useContext(OpenTargetsContext);
  const can = !!t && !!groupId && t.canOpenGroup(groupId);
  return (
    <Tap can={can} open={() => t!.openGroup(groupId!)} label={`Open ${typeof children === "string" ? children : "group"}`} className={className}>
      {children}
    </Tap>
  );
}
