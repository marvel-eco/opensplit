"use client";

import * as React from "react";
import { Heart, Home, Plane, Shapes, User, type LucideIcon } from "lucide-react";
import type { SplitGroupType } from "@saas/contracts/splits";

/**
 * A group's picture (OL-5): a soft gradient tile with one line icon for the
 * kind of group. It is the same drawing wherever a group appears: lists, the
 * top of the group's page, and the pickers. Each gradient's lighter end keeps
 * the white icon at 3:1 or better.
 */
const KIND: Record<SplitGroupType, { icon: LucideIcon; from: string; to: string }> = {
  trip: { icon: Plane, from: "#5b8fd6", to: "#2f548c" },
  home: { icon: Home, from: "#c47c46", to: "#8a4f2a" },
  couple: { icon: Heart, from: "#d6708a", to: "#93405a" },
  other: { icon: Shapes, from: "#8a92a1", to: "#4b5261" },
  personal: { icon: User, from: "#a8923c", to: "#6f5f22" },
};

export function GroupTypeArt({
  type,
  size,
  radius,
}: {
  type: SplitGroupType;
  size: number;
  /** Kept so callers need not change; the picture no longer moves. */
  playing?: boolean;
  /** Corner radius in px; defaults to the app's rounded-square tile. */
  radius?: number;
}) {
  const kind = KIND[type] ?? KIND.other;
  const Icon = kind.icon;
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center text-white"
      style={{
        width: size,
        height: size,
        borderRadius: radius ?? Math.round(size * 0.29),
        background: `linear-gradient(145deg, ${kind.from}, ${kind.to})`,
      }}
    >
      <Icon style={{ width: size * 0.5, height: size * 0.5 }} strokeWidth={2} />
    </span>
  );
}
