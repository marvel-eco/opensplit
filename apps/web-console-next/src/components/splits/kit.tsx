"use client";

import * as React from "react";
import {
  ArrowLeft,
  BedDouble,
  Car,
  ChevronLeft,
  Clapperboard,
  ReceiptText,
  ShoppingCart,
  User,
  UtensilsCrossed,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { SplitExpenseCategory } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import { personInitials, personTint } from "@/lib/person-avatar";

// ── People ─────────────────────────────────────────────────────────────────

/** Profile photos by user id; PatternAvatar shows one when its seed is in here. */
export const PersonPhotosContext = React.createContext<ReadonlyMap<string, string>>(new Map());

/** Full names by user id. A screen may say "You" or "Ben S."; the picture always has the initials of the real name. */
export const PersonNamesContext = React.createContext<ReadonlyMap<string, string>>(new Map());

/** Photo URLs that failed to load this session, so we don't retry them on every render. */
const brokenPhotos = new Set<string>();

/** A plain person on grey: "Just me", and anyone whose name has no letters to show. */
export function PersonIcon({ size, className }: { size: number; className?: string | undefined }) {
  return (
    <span
      aria-hidden
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--sw-bg-3)] text-[var(--sw-fg-2)]", className)}
      style={{ width: size, height: size }}
    >
      <User style={{ width: size * 0.5, height: size * 0.5 }} strokeWidth={2} />
    </span>
  );
}

/** Below this size one initial is readable and two are not. */
const TWO_INITIALS_FROM = 30;

/** A person's photo, or their initials on their own soft tint (OL-16). */
export function PatternAvatar({
  seed,
  name,
  size,
  className,
  label,
  photoUrl,
}: {
  /** The person's user id: it finds their photo and name and decides their tint. */
  seed: string;
  /** Used when the app doesn't know the id: someone just typed in, or a contact. */
  name: string;
  size: number;
  className?: string | undefined;
  /** Accessible name; omit when the name is printed beside it. */
  label?: string | undefined;
  /** Overrides the photo looked up by seed. */
  photoUrl?: string | null | undefined;
}) {
  const photos = React.useContext(PersonPhotosContext);
  const names = React.useContext(PersonNamesContext);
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
  const two = size >= TWO_INITIALS_FROM;
  const initials = personInitials(names.get(seed) ?? name, two ? 2 : 1);
  if (!initials) return <PersonIcon size={size} className={className} />;
  const tint = personTint(seed);
  return (
    <span
      className={cn("inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-semibold leading-none", className)}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * (two ? 0.375 : 0.5)),
        background: `var(--sw-person-${tint})`,
        color: `var(--sw-person-${tint}-fg)`,
      }}
    >
      {initials}
    </span>
  );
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

/** Back, as the device draws it: a chevron, or Android's arrow (OL-23; the CSS in sw-ui.tsx picks one). */
export function BackIcon(): React.ReactElement {
  return (
    <>
      <ChevronLeft className="sw-back-ios h-6 w-6" />
      <ArrowLeft className="sw-back-android h-6 w-6" />
    </>
  );
}

/** Round, raised icon button used in phone headers (🔍, ✕, ‹, ⚙). */
export const ROUND_BTN =
  "sw-glass sw-round flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--sw-bg-3)] text-[var(--sw-fg)] shadow-[0_1px_3px_rgba(0,0,0,0.3)] transition-[filter] hover:brightness-110 active:brightness-90";
/** Raised pill button (e.g. "Add friends"). */
export const PILL_BTN =
  "sw-glass sw-pill flex h-10 shrink-0 items-center justify-center rounded-full bg-[var(--sw-bg-3)] px-4 text-[15px] font-bold text-[var(--sw-fg)] shadow-[0_1px_3px_rgba(0,0,0,0.3)] transition-[filter] hover:brightness-110 active:brightness-90";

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
  "-mx-0.5 inline rounded-[3px] px-0.5 text-inherit [font:inherit] cursor-pointer hover:bg-[var(--sw-bg-3)] active:bg-[var(--sw-tint)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--sw-accent)]";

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
