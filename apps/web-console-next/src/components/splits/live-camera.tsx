"use client";

/**
 * The live camera in Scan (RS-6, LS-6): opens as soon as Scan does, edge to
 * edge. When it finds the receipt it lights it up (an outline that follows the
 * paper, everything else dimmed), snaps it by itself once it is steady and
 * sharp, and straightens and crops it. Tap the view to focus there. Where the
 * camera can't open (no permission, no camera, an old browser) the sheet falls
 * back to the system camera and photo picker.
 */

import * as React from "react";
import { useReducedMotion } from "framer-motion";
import { Flashlight, FlashlightOff, ImageUp, Zap, ZapOff } from "lucide-react";
import { cn } from "@/lib/cn";
import { haptic } from "@/lib/native";
import {
  FULL_FRAME,
  SteadyTracker,
  detectReceipt,
  grow,
  outputSize,
  sharpness,
  toGray,
  toPixels,
  warpQuad,
  type Quad,
} from "@/lib/receipt-detect";
import { POP_MS, QuadFollower, boxQuad, coverBox, popQuad, quadInBox, quadTransform, roundedQuadPath, type Box } from "@/lib/receipt-overlay";

/** What a capture hands back: the cropped photo, and the full frame and quad so the crop can be adjusted. */
export interface Capture {
  file: File;
  original: string;
  quad: Quad;
}

/** The moment of capture: enough to animate at once. `developSnap` makes the real photo from it. */
export interface Snap {
  frame: HTMLCanvasElement;
  quad: Quad;
  /** A small straightened crop, quick to make. */
  preview: HTMLCanvasElement;
  /** Where the camera view was on screen (the frame covers it). */
  view: Box;
}

const SAMPLE_W = 160;
const TICK_MS = 160;
const MAX_EDGE = 1600;
const PREVIEW_EDGE = 640;
/** The rounded corners: the outline's, and the card's it turns into. */
const OUTLINE_R = 14;
export const CARD_RADIUS = 24;
export const CARD_SHADOW = "shadow-[0_12px_40px_rgba(0,0,0,0.25)]";
/** How far everything but the receipt is dimmed. */
const DIM = 0.45;
const LIT = "#ffc857";
const PILL = "rounded-full bg-black/60 text-white";

/** Straighten `quad` of an image (or video frame) onto a canvas, its long edge at most `maxEdge`. */
function straighten(source: CanvasImageSource, sw: number, sh: number, quad: Quad, maxEdge: number): HTMLCanvasElement {
  const full = document.createElement("canvas");
  // Work at most at 2× the output edge: enough detail, bounded memory.
  const scale = Math.min(1, (maxEdge * 2) / Math.max(sw, sh));
  full.width = Math.round(sw * scale);
  full.height = Math.round(sh * scale);
  const fctx = full.getContext("2d", { willReadFrequently: true })!;
  fctx.drawImage(source, 0, 0, full.width, full.height);
  const q = toPixels(quad, full.width, full.height);
  const { w, h } = outputSize(q, maxEdge);
  const src = fctx.getImageData(0, 0, full.width, full.height);
  const out = warpQuad(src.data, full.width, full.height, q, w, h);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.putImageData(new ImageData(out as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  return canvas;
}

/** Straighten `quad` of an image and encode it as a JPEG file. */
export async function cropToFile(source: CanvasImageSource, sw: number, sh: number, quad: Quad): Promise<File> {
  const canvas = straighten(source, sw, sh, quad, MAX_EDGE);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88));
  if (!blob) throw new Error("Couldn't save the photo");
  return new File([blob], "receipt.jpg", { type: "image/jpeg" });
}

/** The full-size photo of a snap. Heavy: call it once the animation is over. */
export async function developSnap({ frame, quad }: Snap): Promise<Capture> {
  const file = await cropToFile(frame, frame.width, frame.height, quad);
  const c = document.createElement("canvas");
  const s = Math.min(1, MAX_EDGE / Math.max(frame.width, frame.height));
  c.width = Math.round(frame.width * s);
  c.height = Math.round(frame.height * s);
  c.getContext("2d")!.drawImage(frame, 0, 0, c.width, c.height);
  return { file, original: c.toDataURL("image/jpeg", 0.9), quad };
}

/** One small grayscale look at a picture, for the detector. */
function look(ctx: CanvasRenderingContext2D, source: CanvasImageSource, sw: number, sh: number) {
  const w = SAMPLE_W;
  const h = Math.max(1, Math.round((SAMPLE_W * sh) / sw));
  if (ctx.canvas.width !== w || ctx.canvas.height !== h) {
    ctx.canvas.width = w;
    ctx.canvas.height = h;
  }
  ctx.drawImage(source, 0, 0, w, h);
  return { gray: toGray(ctx.getImageData(0, 0, w, h).data, w, h), w, h };
}

type CameraCaps = MediaTrackCapabilities & { focusMode?: string[]; pointsOfInterest?: unknown; torch?: boolean };

export function LiveCamera({
  onSnap,
  onUnavailable,
  onLibrary,
}: {
  onSnap: (s: Snap) => void;
  /** The camera couldn't open: show the system camera and picker instead. */
  onUnavailable: () => void;
  onLibrary: () => void;
}) {
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const stageRef = React.useRef<HTMLDivElement>(null);
  const dimRef = React.useRef<SVGPathElement>(null);
  const haloRef = React.useRef<SVGPathElement>(null);
  const lineRef = React.useRef<SVGPathElement>(null);
  const trackRef = React.useRef<MediaStreamTrack | null>(null);
  const tracker = React.useRef(new SteadyTracker());
  const follower = React.useRef(new QuadFollower());
  const sampler = React.useRef<CanvasRenderingContext2D | null>(null);
  /** The stage's size, kept here so drawing never measures the page. */
  const stage = React.useRef({ w: 0, h: 0 });
  const raf = React.useRef(0);
  const busy = React.useRef(false);
  const ticked = React.useRef(false);
  const [found, setFound] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [auto, setAuto] = React.useState(true);
  const [torch, setTorch] = React.useState<boolean | null>(null);
  const [focusAt, setFocusAt] = React.useState<{ x: number; y: number; k: number } | null>(null);
  const autoRef = React.useRef(auto);
  autoRef.current = auto;

  /** Ease the outline toward the last find; stops by itself once it is there. */
  const draw = React.useCallback(() => {
    if (raf.current) return;
    let last = performance.now();
    const frame = (now: number) => {
      raf.current = 0;
      const v = videoRef.current;
      const { w, h } = stage.current;
      const s = follower.current.step(now - last);
      last = now;
      if (!s || !v?.videoWidth || !w) return;
      const path = roundedQuadPath(quadInBox(s.quad, coverBox(w, h, v.videoWidth, v.videoHeight)), OUTLINE_R);
      dimRef.current?.setAttribute("d", `M0 0H${w}V${h}H0Z${path}`);
      haloRef.current?.setAttribute("d", path);
      lineRef.current?.setAttribute("d", path);
      if (!s.arrived) raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
  }, []);

  React.useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      stage.current = { w: el.clientWidth, h: el.clientHeight };
      draw();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    };
  }, [draw]);

  const capture = React.useCallback(() => {
    const video = videoRef.current;
    const el = stageRef.current;
    if (!video || !el || busy.current || !video.videoWidth) return;
    busy.current = true;
    try {
      const frame = document.createElement("canvas");
      frame.width = video.videoWidth;
      frame.height = video.videoHeight;
      frame.getContext("2d")!.drawImage(video, 0, 0);
      video.pause();
      haptic("success");
      // Crop to what was lit up, placed as it is in this very frame. Nothing lit: the whole frame.
      let quad = FULL_FRAME;
      const held = follower.current.held;
      if (held) {
        const l = sampler.current && look(sampler.current, frame, frame.width, frame.height);
        quad = grow((l && detectReceipt(l.gray, l.w, l.h)) ?? held);
      }
      const preview = straighten(frame, frame.width, frame.height, quad, PREVIEW_EDGE);
      const r = el.getBoundingClientRect();
      onSnap({ frame, quad, preview, view: { x: r.left, y: r.top, w: r.width, h: r.height } });
    } catch {
      busy.current = false;
      void video.play().catch(() => undefined);
    }
  }, [onSnap]);

  // Open the camera.
  React.useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!md?.getUserMedia) {
      onUnavailable();
      return;
    }
    md.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } })
      .then(async (s) => {
        if (stopped) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        const track = s.getVideoTracks()[0] ?? null;
        trackRef.current = track;
        const caps = (track?.getCapabilities?.() ?? {}) as CameraCaps;
        if (caps.torch) setTorch(false);
        if (caps.focusMode?.includes("continuous")) {
          await track!.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => undefined);
        }
        const v = videoRef.current;
        if (!v) return;
        v.srcObject = s;
        await v.play().catch(() => undefined);
      })
      .catch(() => {
        if (!stopped) onUnavailable();
      });
    return () => {
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
      trackRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Look for the receipt a few times a second.
  React.useEffect(() => {
    sampler.current ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const timer = window.setInterval(() => {
      const v = videoRef.current;
      const ctx = sampler.current;
      if (!v || !ctx || v.readyState < 2 || !v.videoWidth || busy.current) return;
      const { gray, w, h } = look(ctx, v, v.videoWidth, v.videoHeight);
      const q = detectReceipt(gray, w, h);
      const on = follower.current.push(q);
      if (on && !ticked.current) {
        ticked.current = true;
        haptic("tap");
      }
      setFound(on);
      if (on) draw();
      const p = tracker.current.push(q, sharpness(gray, w, h));
      setProgress(p);
      if (p >= 1 && autoRef.current) capture();
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [capture, draw]);

  /** Tap to focus there (where the camera supports it). */
  const focus = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const v = videoRef.current;
    if (!v?.videoWidth) return;
    const at = { x: e.clientX - r.left, y: e.clientY - r.top };
    // The point in the frame, which the view may cut off at the sides.
    const box = coverBox(r.width, r.height, v.videoWidth, v.videoHeight);
    const x = (at.x - box.x) / box.w;
    const y = (at.y - box.y) / box.h;
    setFocusAt({ ...at, k: Date.now() });
    tracker.current.reset();
    const track = trackRef.current;
    const caps = (track?.getCapabilities?.() ?? {}) as CameraCaps;
    if (!track || !caps.focusMode) return;
    const mode = caps.focusMode.includes("single-shot") ? "single-shot" : caps.focusMode.includes("continuous") ? "continuous" : null;
    if (!mode) return;
    const set: Record<string, unknown> = { focusMode: mode };
    if (caps.pointsOfInterest) set.pointsOfInterest = [{ x, y }];
    void track
      .applyConstraints({ advanced: [set as MediaTrackConstraintSet] })
      .catch(() => undefined)
      .then(() => {
        if (mode !== "single-shot" || !caps.focusMode?.includes("continuous")) return;
        window.setTimeout(() => {
          void trackRef.current?.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => undefined);
        }, 2000);
      });
  };

  React.useEffect(() => {
    if (!focusAt) return;
    const t = window.setTimeout(() => setFocusAt(null), 900);
    return () => window.clearTimeout(t);
  }, [focusAt]);

  const toggleTorch = () => {
    const on = !torch;
    void trackRef.current
      ?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] })
      .then(() => setTorch(on))
      .catch(() => undefined);
  };

  const status = !found ? "Point at the receipt" : auto && progress > 0.5 ? "Hold still…" : "Receipt found";

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-black">
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div ref={stageRef} className="absolute inset-0" onPointerDown={focus}>
          <video ref={videoRef} playsInline muted autoPlay className="block h-full w-full object-cover" aria-label="Camera" />
          <svg
            className={cn("pointer-events-none absolute inset-0 h-full w-full transition-opacity duration-200", found ? "opacity-100" : "opacity-0")}
            data-found={found}
            aria-hidden
          >
            <path ref={dimRef} fill="#000" fillOpacity={DIM} fillRule="evenodd" />
            <path ref={haloRef} fill="none" stroke={LIT} strokeOpacity={0.35} strokeWidth={12} />
            <path ref={lineRef} fill="none" stroke={LIT} strokeWidth={3} />
          </svg>
          {focusAt && (
            <span
              key={focusAt.k}
              className="pointer-events-none absolute h-16 w-16 -translate-x-1/2 -translate-y-1/2 animate-ping rounded-full border-2 border-white"
              style={{ left: focusAt.x, top: focusAt.y }}
              aria-hidden
            />
          )}
        </div>
        <div className="pointer-events-none absolute inset-x-0 top-[max(12px,env(safe-area-inset-top))] flex h-11 items-center justify-center">
          <p className={cn(PILL, "px-4 py-2 text-[15px] font-bold")} role="status">
            {status}
          </p>
        </div>
        {torch !== null && (
          <button
            type="button"
            onClick={toggleTorch}
            aria-pressed={torch}
            aria-label="Torch"
            className={cn("absolute right-4 top-[max(12px,env(safe-area-inset-top))] z-20 flex h-11 w-11 items-center justify-center", PILL, torch && "bg-white text-black")}
          >
            {torch ? <Flashlight className="h-5 w-5" /> : <FlashlightOff className="h-5 w-5" />}
          </button>
        )}
      </div>
      <div className="shrink-0 bg-black px-5 pb-[max(16px,env(safe-area-inset-bottom))] pt-4">
        <div className="mx-auto flex max-w-[480px] items-center justify-between">
          <button type="button" onClick={onLibrary} aria-label="Choose from photos" className="flex h-14 w-14 items-center justify-center rounded-full bg-white/15 text-white">
            <ImageUp className="h-6 w-6" />
          </button>
          <button type="button" onClick={capture} aria-label="Take photo" className="relative flex h-[76px] w-[76px] items-center justify-center rounded-full border-4 border-white">
            <svg viewBox="0 0 36 36" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
              <circle cx="18" cy="18" r="16" fill="none" stroke="var(--sw-mark, #f5a524)" strokeWidth="3" strokeDasharray={`${Math.round(progress * 100.5)} 100.5`} className={cn(!auto && "hidden")} />
            </svg>
            <span className="h-[58px] w-[58px] rounded-full bg-white" />
          </button>
          <button
            type="button"
            onClick={() => setAuto((a) => !a)}
            aria-pressed={auto}
            aria-label={auto ? "Auto capture on" : "Auto capture off"}
            className="flex h-14 w-14 flex-col items-center justify-center rounded-full bg-white/15 text-[10px] font-bold text-white"
          >
            {auto ? <Zap className="h-5 w-5" /> : <ZapOff className="h-5 w-5" />}
            Auto
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The receipt leaving the frame: the frozen picture fades back while the paper
 * straightens into a card and settles where `slot` is. Sits over the whole
 * sheet; calls `onDone` once the real card can take over.
 */
export function ReceiptPop({ snap, slot, onDone }: { snap: Snap; slot: React.RefObject<HTMLElement | null>; onDone: () => void }) {
  const reduced = useReducedMotion();
  const root = React.useRef<HTMLDivElement>(null);
  const back = React.useRef<HTMLDivElement>(null);
  const card = React.useRef<HTMLDivElement>(null);
  const shadow = React.useRef<HTMLDivElement>(null);
  const done = React.useRef(onDone);
  done.current = onDone;

  React.useLayoutEffect(() => {
    const el = root.current!;
    const { frame, preview, view, quad } = snap;
    const o = el.getBoundingClientRect();
    const at = { x: view.x - o.left, y: view.y - o.top, w: view.w, h: view.h };
    const pic = coverBox(at.w, at.h, frame.width, frame.height);
    const from = quadInBox(quad, { ...pic, x: at.x + pic.x, y: at.y + pic.y });
    // The card is laid out at its final size, so it lands sharp. Before the slot exists, any size of the right shape will do.
    const place = (w: number, h: number, q: Quad) => {
      const c = card.current!;
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      try {
        c.style.transform = quadTransform(w, h, q);
      } catch {
        // corners in a line: nothing to fly, the fade alone does it
        c.style.opacity = "0";
      }
    };
    if (!reduced) place(preview.width / 2, preview.height / 2, from);

    let id = 0;
    let begun = 0;
    let to: Box | null = null;
    const mounted = performance.now();
    const tick = (now: number) => {
      if (!to) {
        const r = slot.current?.getBoundingClientRect();
        if (r?.width) {
          to = { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
          begun = now;
        } else if (now - mounted > 1000) return done.current();
      }
      if (to) {
        const t = Math.min(1, (now - begun) / POP_MS);
        back.current!.style.opacity = String((1 - t) ** 2);
        if (!reduced) {
          place(to.w, to.h, popQuad(from, boxQuad(to), t));
          shadow.current!.style.opacity = String(t);
        }
        if (t >= 1) return done.current();
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [snap, slot, reduced]);

  /** Put a canvas we already have on the page, filling its parent. */
  const mount = (canvas: HTMLCanvasElement, fit: string) => (el: HTMLDivElement | null) => {
    if (!el) return;
    canvas.style.cssText = `display:block;width:100%;height:100%;object-fit:${fit}`;
    el.replaceChildren(canvas);
  };
  const mountFrame = React.useMemo(() => mount(snap.frame, "cover"), [snap]);
  const mountCard = React.useMemo(() => mount(snap.preview, "fill"), [snap]);

  return (
    <div ref={root} className="absolute inset-0 z-30 overflow-hidden" data-pop aria-hidden>
      <div ref={back} className="absolute inset-0 bg-black">
        <div ref={mountFrame} className="absolute inset-x-0 top-0" style={{ height: snap.view.h }} />
        <div className="absolute inset-0 bg-black" style={{ opacity: DIM }} />
      </div>
      {!reduced && (
        <div ref={card} className="absolute left-0 top-0 origin-top-left will-change-transform">
          <div ref={shadow} className={cn("absolute inset-0 opacity-0", CARD_SHADOW)} style={{ borderRadius: CARD_RADIUS }} />
          <div ref={mountCard} className="absolute inset-0 overflow-hidden" style={{ borderRadius: CARD_RADIUS }} />
        </div>
      )}
    </div>
  );
}

/** Move the four corners of a capture's crop, then straighten again. */
export function CropEditor({ capture, onDone, onCancel }: { capture: Capture; onDone: (file: File) => void; onCancel: () => void }) {
  const [quad, setQuad] = React.useState<Quad>(capture.quad);
  const [img, setImg] = React.useState<HTMLImageElement | null>(null);
  const [busy, setBusy] = React.useState(false);
  const box = React.useRef<HTMLDivElement>(null);
  const drag = React.useRef<number | null>(null);

  React.useEffect(() => {
    const i = new Image();
    i.onload = () => setImg(i);
    i.src = capture.original;
  }, [capture.original]);

  const move = (e: React.PointerEvent) => {
    const idx = drag.current;
    const r = box.current?.getBoundingClientRect();
    if (idx === null || !r) return;
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    setQuad((q) => q.map((p, i) => (i === idx ? { x, y } : p)) as Quad);
  };

  const apply = async () => {
    if (!img || busy) return;
    setBusy(true);
    try {
      onDone(await cropToFile(img, img.naturalWidth, img.naturalHeight, quad));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-black text-white">
      <div className="min-h-0 flex-1 p-6" onPointerMove={move} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}>
        <div className="flex h-full w-full items-center justify-center" style={{ containerType: "size" }}>
          {img && (
            // Exactly the picture's shape, as large as fits: the corners are placed in fractions of this box.
            <div
              ref={box}
              className="relative touch-none"
              style={{ aspectRatio: `${img.naturalWidth} / ${img.naturalHeight}`, width: `min(100cqw, ${(100 * img.naturalWidth) / img.naturalHeight}cqh)` }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={capture.original} alt="Full photo" className="block h-full w-full object-contain" draggable={false} />
              <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
                <polygon points={quad.map((p) => `${p.x},${p.y}`).join(" ")} fill="rgba(245,165,36,0.2)" stroke="#f5a524" strokeWidth={3} vectorEffect="non-scaling-stroke" />
              </svg>
              {quad.map((p, i) => (
                <span
                  key={i}
                  role="slider"
                  aria-label={["Top left corner", "Top right corner", "Bottom right corner", "Bottom left corner"][i]}
                  aria-valuenow={Math.round(p.x * 100)}
                  tabIndex={0}
                  onPointerDown={(e) => {
                    drag.current = i;
                    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                  }}
                  onPointerMove={move}
                  className="absolute h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-[#f5a524]/70"
                  style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="shrink-0 px-5 pb-[max(16px,env(safe-area-inset-bottom))] pt-3">
        <div className="mx-auto flex max-w-[480px] gap-3">
          <button type="button" onClick={() => setQuad(FULL_FRAME)} className="h-14 flex-1 rounded-full bg-white/15 text-[16px] font-bold">
            Full photo
          </button>
          <button type="button" onClick={onCancel} className="h-14 flex-1 rounded-full bg-white/15 text-[16px] font-bold">
            Cancel
          </button>
          <button type="button" onClick={() => void apply()} disabled={busy || !img} className="h-14 flex-1 rounded-full bg-[#f5a524] text-[16px] font-bold text-[#14161a] disabled:opacity-50">
            {busy ? "…" : "Done"}
          </button>
        </div>
      </div>
    </div>
  );
}
