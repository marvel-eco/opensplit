"use client";

/**
 * The live camera in Scan (RS-6): opens as soon as Scan does, outlines the
 * receipt it finds, snaps it by itself once it is steady and sharp, and
 * straightens and crops it. Tap the view to focus there. Where the camera
 * can't open (no permission, no camera, an old browser) the sheet falls back
 * to the system camera and photo picker.
 */

import * as React from "react";
import { ImageUp, Zap, ZapOff } from "lucide-react";
import { cn } from "@/lib/cn";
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

/** What a capture hands back: the cropped photo, and the full frame and quad so the crop can be adjusted. */
export interface Capture {
  file: File;
  original: string;
  quad: Quad;
}

const SAMPLE_W = 160;
const TICK_MS = 160;
const MAX_EDGE = 1600;

/** Straighten `quad` of an image (or video frame) and encode it as a JPEG file. */
export async function cropToFile(source: CanvasImageSource, sw: number, sh: number, quad: Quad): Promise<File> {
  const full = document.createElement("canvas");
  // Work at most at 2× the output edge: enough detail, bounded memory.
  const scale = Math.min(1, (MAX_EDGE * 2) / Math.max(sw, sh));
  full.width = Math.round(sw * scale);
  full.height = Math.round(sh * scale);
  const fctx = full.getContext("2d", { willReadFrequently: true })!;
  fctx.drawImage(source, 0, 0, full.width, full.height);
  const q = toPixels(quad, full.width, full.height);
  const { w, h } = outputSize(q, MAX_EDGE);
  const src = fctx.getImageData(0, 0, full.width, full.height);
  const out = warpQuad(src.data, full.width, full.height, q, w, h);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.putImageData(new ImageData(out as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88));
  if (!blob) throw new Error("Couldn't save the photo");
  return new File([blob], "receipt.jpg", { type: "image/jpeg" });
}

function frameDataUrl(video: HTMLVideoElement): string {
  const c = document.createElement("canvas");
  const s = Math.min(1, MAX_EDGE / Math.max(video.videoWidth, video.videoHeight));
  c.width = Math.round(video.videoWidth * s);
  c.height = Math.round(video.videoHeight * s);
  c.getContext("2d")!.drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.9);
}

type FocusCaps = MediaTrackCapabilities & { focusMode?: string[]; pointsOfInterest?: unknown };

export function LiveCamera({
  onCapture,
  onUnavailable,
  onLibrary,
}: {
  onCapture: (c: Capture) => void;
  /** The camera couldn't open: show the system camera and picker instead. */
  onUnavailable: () => void;
  onLibrary: () => void;
}) {
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const trackRef = React.useRef<MediaStreamTrack | null>(null);
  const tracker = React.useRef(new SteadyTracker());
  const busy = React.useRef(false);
  const [size, setSize] = React.useState<{ w: number; h: number } | null>(null);
  const [quad, setQuad] = React.useState<Quad | null>(null);
  const [progress, setProgress] = React.useState(0);
  const [auto, setAuto] = React.useState(true);
  const [flash, setFlash] = React.useState(false);
  const [focusAt, setFocusAt] = React.useState<{ x: number; y: number; k: number } | null>(null);
  const autoRef = React.useRef(auto);
  autoRef.current = auto;
  const quadRef = React.useRef<Quad | null>(null);

  const capture = React.useCallback(async () => {
    const video = videoRef.current;
    if (!video || busy.current || !video.videoWidth) return;
    busy.current = true;
    setFlash(true);
    try {
      const q = quadRef.current ? grow(quadRef.current) : FULL_FRAME;
      const original = frameDataUrl(video);
      const file = await cropToFile(video, video.videoWidth, video.videoHeight, q);
      onCapture({ file, original, quad: q });
    } catch {
      busy.current = false;
      setFlash(false);
    }
  }, [onCapture]);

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
        const caps = (track?.getCapabilities?.() ?? {}) as FocusCaps;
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
    const sample = document.createElement("canvas");
    const ctx = sample.getContext("2d", { willReadFrequently: true });
    const timer = window.setInterval(() => {
      const v = videoRef.current;
      if (!v || !ctx || v.readyState < 2 || !v.videoWidth || busy.current) return;
      if (!size || size.w !== v.videoWidth || size.h !== v.videoHeight) setSize({ w: v.videoWidth, h: v.videoHeight });
      const w = SAMPLE_W;
      const h = Math.max(1, Math.round((SAMPLE_W * v.videoHeight) / v.videoWidth));
      sample.width = w;
      sample.height = h;
      ctx.drawImage(v, 0, 0, w, h);
      const gray = toGray(ctx.getImageData(0, 0, w, h).data, w, h);
      const q = detectReceipt(gray, w, h);
      quadRef.current = q;
      setQuad(q);
      const p = tracker.current.push(q, sharpness(gray, w, h));
      setProgress(p);
      if (p >= 1 && autoRef.current) void capture();
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [size, capture]);

  /** Tap to focus there (where the camera supports it). */
  const focus = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    setFocusAt({ x, y, k: Date.now() });
    tracker.current.reset();
    const track = trackRef.current;
    const caps = (track?.getCapabilities?.() ?? {}) as FocusCaps;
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

  const points = quad ? quad.map((p) => `${p.x},${p.y}`).join(" ") : "";
  const status = !quad ? "Point at a receipt" : progress >= 1 ? "Got it" : progress > 0.5 ? "Hold still…" : "Receipt found";

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-black">
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        <div
          className="relative max-h-full max-w-full"
          style={size ? { aspectRatio: `${size.w} / ${size.h}`, height: "100%" } : { width: "100%", height: "100%" }}
          onPointerDown={focus}
        >
          <video ref={videoRef} playsInline muted autoPlay className="block h-full w-full object-contain" aria-label="Camera" />
          {quad && (
            <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
              <polygon
                points={points}
                fill="rgba(31,138,109,0.18)"
                stroke={progress >= 1 ? "#ffffff" : "var(--sw-teal, #1f8a6d)"}
                strokeWidth={3}
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
              />
            </svg>
          )}
          {focusAt && (
            <span
              key={focusAt.k}
              className="pointer-events-none absolute h-16 w-16 -translate-x-1/2 -translate-y-1/2 animate-ping rounded-full border-2 border-white"
              style={{ left: `${focusAt.x * 100}%`, top: `${focusAt.y * 100}%` }}
              aria-hidden
            />
          )}
          {flash && <span className="pointer-events-none absolute inset-0 bg-white/70" aria-hidden />}
        </div>
        <p className="pointer-events-none absolute inset-x-0 top-3 text-center text-[15px] font-bold text-white drop-shadow" role="status">
          {status}
        </p>
      </div>
      <div className="shrink-0 bg-black px-5 pb-[max(16px,env(safe-area-inset-bottom))] pt-4">
        <div className="mx-auto flex max-w-[480px] items-center justify-between">
          <button type="button" onClick={onLibrary} aria-label="Choose from photos" className="flex h-14 w-14 items-center justify-center rounded-full bg-white/15 text-white">
            <ImageUp className="h-6 w-6" />
          </button>
          <button type="button" onClick={() => void capture()} aria-label="Take photo" className="relative flex h-[76px] w-[76px] items-center justify-center rounded-full border-4 border-white">
            <svg viewBox="0 0 36 36" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
              <circle cx="18" cy="18" r="16" fill="none" stroke="var(--sw-teal, #1f8a6d)" strokeWidth="3" strokeDasharray={`${Math.round(progress * 100.5)} 100.5`} className={cn(!auto && "hidden")} />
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
      <div className="flex min-h-0 flex-1 items-center justify-center p-6" onPointerMove={move} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}>
        {img && (
          <div ref={box} className="relative max-h-full max-w-full touch-none" style={{ aspectRatio: `${img.naturalWidth} / ${img.naturalHeight}`, height: "100%" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={capture.original} alt="Full photo" className="block h-full w-full object-contain" draggable={false} />
            <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
              <polygon points={quad.map((p) => `${p.x},${p.y}`).join(" ")} fill="rgba(31,138,109,0.2)" stroke="#1f8a6d" strokeWidth={3} vectorEffect="non-scaling-stroke" />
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
                className="absolute h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-[#1f8a6d]/70"
                style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
              />
            ))}
          </div>
        )}
      </div>
      <div className="shrink-0 px-5 pb-[max(16px,env(safe-area-inset-bottom))] pt-3">
        <div className="mx-auto flex max-w-[480px] gap-3">
          <button type="button" onClick={() => setQuad(FULL_FRAME)} className="h-14 flex-1 rounded-full bg-white/15 text-[16px] font-bold">
            Full photo
          </button>
          <button type="button" onClick={onCancel} className="h-14 flex-1 rounded-full bg-white/15 text-[16px] font-bold">
            Cancel
          </button>
          <button type="button" onClick={() => void apply()} disabled={busy || !img} className="h-14 flex-1 rounded-full bg-[#1f8a6d] text-[16px] font-bold disabled:opacity-50">
            {busy ? "…" : "Done"}
          </button>
        </div>
      </div>
    </div>
  );
}
