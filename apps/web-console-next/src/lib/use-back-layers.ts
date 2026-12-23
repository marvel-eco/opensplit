"use client";

import * as React from "react";
import { backStack } from "./back-stack";
import { setNativeBackLayers } from "./native";

/** One thing Back can close: whether it is open now, and how to close it. */
export type BackLayer = readonly [open: boolean, close: () => void];

/**
 * Make Back (Android's, a browser's, an edge swipe) close these, top first
 * (MB-22). List them outermost first: when two open in the same moment, the
 * later one in the list is on top. A layer that closes by itself gives its
 * Back step up again. Safe to use in several components at once: they share
 * one stack.
 */
export function useBackLayers(layers: readonly BackLayer[]): void {
  const closers = React.useRef<Array<() => void>>([]);
  closers.current = layers.map(([, close]) => close);
  const releases = React.useRef<Array<(() => void) | null>>([]);
  const open = layers.map(([o]) => (o ? "1" : "0")).join("");

  React.useEffect(() => {
    backStack(setNativeBackLayers)?.start();
  }, []);

  React.useEffect(() => {
    const stack = backStack(setNativeBackLayers);
    if (!stack) return;
    for (let i = 0; i < open.length; i++) {
      const isOpen = open[i] === "1";
      const held = releases.current[i] ?? null;
      if (isOpen && !held) releases.current[i] = stack.open(() => closers.current[i]?.());
      else if (!isOpen && held) {
        held();
        releases.current[i] = null;
      }
    }
  }, [open]);

  // Gone from the screen altogether: give every step back.
  React.useEffect(
    () => () => {
      for (const release of releases.current) release?.();
      releases.current = [];
    },
    [],
  );
}
