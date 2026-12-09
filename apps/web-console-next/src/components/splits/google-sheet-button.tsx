"use client";

import * as React from "react";

/**
 * Google's own in-page sign-in (Google Identity Services). On phones Google
 * shows its account picker as a bottom sheet over our page (One Tap), and its
 * button opens a small popup on desktop — the page never navigates away.
 *
 * Renders nothing and calls `onUnavailable` when the script can't load (ad
 * blockers, offline), so the caller can show the redirect button instead.
 */

interface GisCredential {
  credential?: string;
}
interface GisId {
  initialize(cfg: Record<string, unknown>): void;
  renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
  prompt(): void;
  cancel(): void;
}
declare global {
  interface Window {
    google?: { accounts?: { id?: GisId } };
  }
}

const SRC = "https://accounts.google.com/gsi/client";
let loading: Promise<GisId> | null = null;

function loadGis(): Promise<GisId> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  loading ??= new Promise<GisId>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SRC;
    s.async = true;
    s.onload = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error("gis")));
    s.onerror = () => {
      loading = null;
      reject(new Error("gis"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export function GoogleSheetButton({
  clientId,
  onCredential,
  onUnavailable,
}: {
  clientId: string;
  onCredential: (credential: string) => void;
  onUnavailable: () => void;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const cb = React.useRef(onCredential);
  cb.current = onCredential;

  React.useEffect(() => {
    let gone = false;
    let gis: GisId | null = null;
    loadGis()
      .then((id) => {
        if (gone || !ref.current) return;
        gis = id;
        id.initialize({
          client_id: clientId,
          callback: (r: GisCredential) => r.credential && cb.current(r.credential),
          ux_mode: "popup",
          auto_select: false,
          cancel_on_tap_outside: true,
          itp_support: true,
          use_fedcm_for_prompt: true,
          context: "signin",
        });
        id.renderButton(ref.current, {
          type: "standard",
          theme: "outline",
          size: "large",
          shape: "pill",
          text: "continue_with",
          logo_alignment: "center",
          width: Math.min(400, ref.current.clientWidth || 320),
        });
        // One Tap: Google's bottom sheet on phones, a corner card on desktop.
        id.prompt();
      })
      .catch(() => !gone && onUnavailable());
    return () => {
      gone = true;
      gis?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  // Google draws a stand-in button, then its real one in a frame below it until the
  // frame has loaded. The 40px window shows one button throughout instead of two.
  // `color-scheme: light` matches the frame's own scheme, so it stays see-through
  // on a dark page instead of sitting in a white box.
  return (
    <div className="flex h-12 w-full items-center justify-center">
      <div ref={ref} className="h-10 w-full overflow-hidden rounded-full [color-scheme:light]" data-testid="google-gis" />
    </div>
  );
}
