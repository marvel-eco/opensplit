"use client";

import * as React from "react";
import { isNative } from "./native";

/**
 * "Install app": registers the service worker, keeps the browser's install
 * prompt (Chrome/Edge/Android fire `beforeinstallprompt` once, early, so it is
 * caught at module load), and says how to install where there is no prompt
 * (iPhone Safari: Share → Add to Home Screen).
 */

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    notify();
  });
  if ("serviceWorker" in navigator && window.location.protocol === "https:") {
    // Register now if the page already loaded (we often arrive by in-app
    // navigation, after "load" fired) — without a worker Chrome never offers
    // its one-tap install.
    const register = () =>
      navigator.serviceWorker.register("/sw.js").catch(() => {
        /* installability is a nice-to-have; never break the app */
      });
    if (document.readyState === "complete") void register();
    else window.addEventListener("load", () => void register(), { once: true });
  }
}

export type InstallPlatform = "prompt" | "ios" | "manual";

/**
 * True when SplitEco already runs as an app: installed to the Home Screen, or
 * the iOS/Android app (epic mobile-apps), where "Install SplitEco" (the Home
 * banner and the Account row) makes no sense.
 */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    isNative() ||
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export function useInstallApp() {
  const [, force] = React.useReducer((n: number) => n + 1, 0);
  const [installed, setInstalled] = React.useState(false);
  React.useEffect(() => {
    setInstalled(isStandalone());
    listeners.add(force);
    return () => {
      listeners.delete(force);
    };
  }, []);
  const platform: InstallPlatform = deferred ? "prompt" : isIOS() ? "ios" : "manual";
  const install = React.useCallback(async (): Promise<"accepted" | "dismissed" | "instructions"> => {
    if (!deferred) return "instructions";
    const ev = deferred;
    await ev.prompt();
    const { outcome } = await ev.userChoice;
    deferred = null;
    notify();
    if (outcome === "accepted") setInstalled(true);
    return outcome;
  }, []);
  return { installed, platform, install };
}
