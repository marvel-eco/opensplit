/**
 * Receipt finding for the live camera (RS-6): pure functions over small
 * grayscale frames, so they run every few hundred milliseconds on a phone and
 * are tested without a browser.
 *
 * A receipt is a bright sheet on a darker background. Each frame is shrunk to
 * about 160 px, thresholded (Otsu), and the largest bright blob is taken as the
 * paper; its four extreme points are the corners. Capture then straightens
 * that quad into a rectangle (a homography with bilinear sampling).
 */

export interface Pt {
  x: number;
  y: number;
}

/** Corners in frame fractions (0..1), clockwise from top-left. */
export type Quad = [Pt, Pt, Pt, Pt];

/** RGBA → luminance. */
export function toGray(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8Array {
  const g = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) {
    g[i] = (rgba[p]! * 77 + rgba[p + 1]! * 150 + rgba[p + 2]! * 29) >> 8;
  }
  return g;
}

/** Otsu's threshold over a grayscale buffer. */
export function otsu(gray: Uint8Array): number {
  const hist = new Array<number>(256).fill(0);
  for (const v of gray) hist[v]!++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i]!;
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let t = 127;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]!;
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += i * hist[i]!;
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      t = i;
    }
  }
  return t;
}

/** Smallest share of the frame a receipt may cover, and the largest (beyond it, the paper fills the view: no crop). */
export const MIN_AREA = 0.08;
export const MAX_AREA = 0.95;
/** The blob must fill this much of its own quad, so a stray bright shape is not taken for paper. */
export const MIN_FILL = 0.6;

/**
 * Find the receipt in a grayscale frame. Null when there is no clear sheet
 * (too small, the whole frame, an odd shape, or no contrast).
 */
export function detectReceipt(gray: Uint8Array, w: number, h: number): Quad | null {
  const t = otsu(gray);
  // Little contrast between paper and background: nothing to find.
  let lo = 0;
  let hi = 0;
  let nLo = 0;
  let nHi = 0;
  for (const v of gray) {
    if (v > t) {
      hi += v;
      nHi++;
    } else {
      lo += v;
      nLo++;
    }
  }
  if (!nLo || !nHi || hi / nHi - lo / nLo < 40) return null;

  const label = new Int32Array(w * h).fill(-1);
  const stack = new Int32Array(w * h);
  let bestSize = 0;
  let bestId = -1;
  let id = 0;
  for (let start = 0; start < gray.length; start++) {
    if (gray[start]! <= t || label[start] !== -1) continue;
    let top = 0;
    let size = 0;
    stack[top++] = start;
    label[start] = id;
    while (top) {
      const i = stack[--top]!;
      size++;
      const x = i % w;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w];
      for (const j of nb) {
        if (j < 0 || j >= gray.length || label[j] !== -1 || gray[j]! <= t) continue;
        label[j] = id;
        stack[top++] = j;
      }
    }
    if (size > bestSize) {
      bestSize = size;
      bestId = id;
    }
    id++;
  }
  const share = bestSize / (w * h);
  if (bestId < 0 || share < MIN_AREA || share > MAX_AREA) return null;

  let tl = { s: Infinity, x: 0, y: 0 };
  let br = { s: -Infinity, x: 0, y: 0 };
  let tr = { s: -Infinity, x: 0, y: 0 };
  let bl = { s: Infinity, x: 0, y: 0 };
  for (let i = 0; i < label.length; i++) {
    if (label[i] !== bestId) continue;
    const x = i % w;
    const y = (i - x) / w;
    const sum = x + y;
    const diff = x - y;
    if (sum < tl.s) tl = { s: sum, x, y };
    if (sum > br.s) br = { s: sum, x, y };
    if (diff > tr.s) tr = { s: diff, x, y };
    if (diff < bl.s) bl = { s: diff, x, y };
  }
  const quad: Quad = [
    { x: tl.x / (w - 1), y: tl.y / (h - 1) },
    { x: tr.x / (w - 1), y: tr.y / (h - 1) },
    { x: br.x / (w - 1), y: br.y / (h - 1) },
    { x: bl.x / (w - 1), y: bl.y / (h - 1) },
  ];
  const qArea = quadArea(quad) * (w - 1) * (h - 1);
  if (qArea <= 0 || bestSize / qArea < MIN_FILL) return null;
  return quad;
}

/** Shoelace area of a quad (in the quad's own units). */
export function quadArea(q: Quad): number {
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const p = q[i]!;
    const n = q[(i + 1) % 4]!;
    a += p.x * n.y - n.x * p.y;
  }
  return Math.abs(a) / 2;
}

/** How far the furthest corner moved between two quads (frame fractions). */
export function quadShift(a: Quad, b: Quad): number {
  let m = 0;
  for (let i = 0; i < 4; i++) m = Math.max(m, Math.hypot(a[i]!.x - b[i]!.x, a[i]!.y - b[i]!.y));
  return m;
}

/** Variance of the Laplacian: higher is sharper (focus). */
export function sharpness(gray: Uint8Array, w: number, h: number): number {
  let sum = 0;
  let sq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = gray[i - 1]! + gray[i + 1]! + gray[i - w]! + gray[i + w]! - 4 * gray[i]!;
      sum += l;
      sq += l * l;
      n++;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  return sq / n - mean * mean;
}

/** Frames the quad must hold still before auto-capture, how still, and the floor on sharpness. */
export const STEADY_FRAMES = 6;
export const STEADY_SHIFT = 0.025;
export const MIN_SHARPNESS = 30;

/**
 * Auto-capture: ready once the same receipt has held still for a few frames
 * and the picture is about as sharp as it has been (the lens has settled).
 */
export class SteadyTracker {
  private last: Quad | null = null;
  private steady = 0;
  private peak = 0;

  /** Feed a frame; returns progress 0..1 (1 = take it). */
  push(quad: Quad | null, sharp: number): number {
    this.peak = Math.max(this.peak * 0.98, sharp);
    if (!quad) {
      this.last = null;
      this.steady = 0;
      return 0;
    }
    this.steady = this.last && quadShift(this.last, quad) < STEADY_SHIFT ? this.steady + 1 : 0;
    this.last = quad;
    const focused = sharp >= MIN_SHARPNESS && sharp >= this.peak * 0.7;
    if (!focused) return Math.min(this.steady / STEADY_FRAMES, 0.9);
    return Math.min(this.steady / STEADY_FRAMES, 1);
  }

  reset(): void {
    this.last = null;
    this.steady = 0;
  }
}

/** Solve A·x = b (n×n) by Gaussian elimination with partial pivoting. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r]![c]!) > Math.abs(a[p]![c]!)) p = r;
    [a[c], a[p]] = [a[p]!, a[c]!];
    [b[c], b[p]] = [b[p]!, b[c]!];
    const d = a[c]![c]!;
    if (Math.abs(d) < 1e-12) throw new Error("degenerate quad");
    for (let r = c + 1; r < n; r++) {
      const f = a[r]![c]! / d;
      for (let k = c; k < n; k++) a[r]![k]! -= f * a[c]![k]!;
      b[r]! -= f * b[c]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r]!;
    for (let k = r + 1; k < n; k++) s -= a[r]![k]! * x[k]!;
    x[r] = s / a[r]![r]!;
  }
  return x;
}

/** The homography taking each `from` point to its `to` point: [h0..h7], h8 = 1. */
export function homography(from: Pt[], to: Pt[]): number[] {
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i]!;
    const { x: u, y: v } = to[i]!;
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  return solve(a, b);
}

export function applyH(hm: number[], x: number, y: number): Pt {
  const d = hm[6]! * x + hm[7]! * y + 1;
  return { x: (hm[0]! * x + hm[1]! * y + hm[2]!) / d, y: (hm[3]! * x + hm[4]! * y + hm[5]!) / d };
}

/** The straightened size of a quad in pixels, its long edge capped at `maxEdge`. */
export function outputSize(q: Pt[], maxEdge: number): { w: number; h: number } {
  const d = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
  const w = Math.max(d(q[0]!, q[1]!), d(q[3]!, q[2]!));
  const h = Math.max(d(q[0]!, q[3]!), d(q[1]!, q[2]!));
  const s = Math.min(1, maxEdge / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/**
 * Straighten the quad `q` (source pixels, clockwise from top-left) of an RGBA
 * image into an `outW`×`outH` rectangle, sampling bilinearly.
 */
export function warpQuad(src: Uint8ClampedArray, sw: number, sh: number, q: Pt[], outW: number, outH: number): Uint8ClampedArray {
  const rect = [
    { x: 0, y: 0 },
    { x: outW - 1, y: 0 },
    { x: outW - 1, y: outH - 1 },
    { x: 0, y: outH - 1 },
  ];
  const hm = homography(rect, q);
  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const p = applyH(hm, x, y);
      const fx = Math.min(Math.max(p.x, 0), sw - 1);
      const fy = Math.min(Math.max(p.y, 0), sh - 1);
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = Math.min(x0 + 1, sw - 1);
      const y1 = Math.min(y0 + 1, sh - 1);
      const ax = fx - x0;
      const ay = fy - y0;
      const o = (y * outW + x) * 4;
      for (let c = 0; c < 4; c++) {
        const v00 = src[(y0 * sw + x0) * 4 + c]!;
        const v10 = src[(y0 * sw + x1) * 4 + c]!;
        const v01 = src[(y1 * sw + x0) * 4 + c]!;
        const v11 = src[(y1 * sw + x1) * 4 + c]!;
        out[o + c] = (v00 * (1 - ax) + v10 * ax) * (1 - ay) + (v01 * (1 - ax) + v11 * ax) * ay;
      }
    }
  }
  return out;
}

/** A quad in frame fractions → source pixels. */
export function toPixels(q: Quad, w: number, h: number): Pt[] {
  return q.map((p) => ({ x: p.x * (w - 1), y: p.y * (h - 1) }));
}

/** A small margin outward, so the crop does not shave the paper's edge. */
export function grow(q: Quad, by = 0.01): Quad {
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
  return q.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    return { x: Math.min(1, Math.max(0, p.x + (dx / len) * by)), y: Math.min(1, Math.max(0, p.y + (dy / len) * by)) };
  }) as Quad;
}

/** The whole frame as a quad. */
export const FULL_FRAME: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
