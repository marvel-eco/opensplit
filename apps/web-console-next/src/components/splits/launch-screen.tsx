"use client";

import * as React from "react";
import { SplashPicture } from "./splash-picture";
import { SW_GLOBAL_CSS } from "./sw-ui";

/**
 * What every route shows while it gets you to your splits: the same screen as
 * the launch splash, so opening the app is one continuous SplitEco screen —
 * never a blank console page or the old header skeleton in between.
 */
export function LaunchScreen() {
  return (
    <div className="sw-root fixed inset-0 z-[150] bg-[var(--sw-bg)] text-[var(--sw-fg)]" aria-busy="true">
      <style>{SW_GLOBAL_CSS}</style>
      <SplashPicture />
    </div>
  );
}
