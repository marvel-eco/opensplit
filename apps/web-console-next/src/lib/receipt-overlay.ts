/**
 * The geometry behind the scanner's overlay and capture animation (LS-6):
 * following the found receipt smoothly, drawing it with rounded corners, and
 * flying it out of the frame as a card. Pure, so it is tested without a browser.
 */

import { homography, quadShift, type Pt, type Quad } from "./receipt-detect";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where a `frameW`×`frameH` picture lands in a view it covers (`object-fit: cover`, centred). */
export function coverBox(viewW: number, viewH: number, frameW: number, frameH: number): Box {
  const s = Math.max(viewW / frameW, viewH / frameH);
  const w = frameW * s;
  const h = frameH * s;
  return { x: (viewW - w) / 2, y: (viewH - h) / 2, w, h };
}

/** A quad in frame fractions → points in the view the frame covers. */
export function quadInBox(q: Quad, box: Box): Quad {
  return q.map((p) => ({ x: box.x + p.x * box.w, y: box.y + p.y * box.h })) as Quad;
}

export function lerpQuad(a: Quad, b: Quad, t: number): Quad {
  return a.map((p, i) => ({ x: p.x + (b[i]!.x - p.x) * t, y: p.y + (b[i]!.y - p.y) * t })) as Quad;
}

/** Scale a quad about its middle. */
export function scaleQuad(q: Quad, s: number): Quad {
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
  return q.map((p) => ({ x: cx + (p.x - cx) * s, y: cy + (p.y - cy) * s })) as Quad;
}

/**
 * `next` with its corners renumbered to sit closest to `prev`. On a receipt
 * lying near 45° the detector's "top left" can swap between frames; without
 * this the outline would spin through itself.
 */
export function alignCorners(prev: Quad, next: Quad): Quad {
  let best = next;
  let bestD = Infinity;
  for (let k = 0; k < 4; k++) {
    const r = [0, 1, 2, 3].map((i) => next[(i + k) % 4]!) as Quad;
    const d = r.reduce((s, p, i) => s + (p.x - prev[i]!.x) ** 2 + (p.y - prev[i]!.y) ** 2, 0);
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

/** Looks in a row that may miss the receipt before it counts as gone. */
export const HOLD_MISSES = 2;
/** Easing time constant: the outline covers ~63% of the way in this long. */
export const FOLLOW_MS = 90;
/** Closer than this (frame fractions) the outline has arrived. */
export const ARRIVED = 0.0006;
/** The outline appears this much larger and settles onto the paper. */
export const ENTER_SCALE = 1.06;

/**
 * The outline's position. The detector looks a few times a second; this eases
 * the drawn quad toward each find, and holds through a dropped look or two.
 */
export class QuadFollower {
  private found: Quad | null = null;
  private target: Quad | null = null;
  private drawn: Quad | null = null;
  private misses = 0;

  /** Feed one look. Returns whether the receipt counts as found. */
  push(quad: Quad | null): boolean {
    if (!quad) {
      if (this.found && ++this.misses > HOLD_MISSES) this.reset();
      return this.found !== null;
    }
    this.misses = 0;
    this.found = quad;
    this.target = this.target ? alignCorners(this.target, quad) : quad;
    this.drawn ??= scaleQuad(quad, ENTER_SCALE);
    return true;
  }

  /** The last quad the detector really returned, while it is held. */
  get held(): Quad | null {
    return this.found;
  }

  /** Move `dt` ms on. Null when there is nothing to draw. */
  step(dt: number): { quad: Quad; arrived: boolean } | null {
    if (!this.target || !this.drawn) return null;
    this.drawn = lerpQuad(this.drawn, this.target, 1 - Math.exp(-Math.max(0, dt) / FOLLOW_MS));
    const arrived = quadShift(this.drawn, this.target) < ARRIVED;
    if (arrived) this.drawn = this.target;
    return { quad: this.drawn, arrived };
  }

  reset(): void {
    this.found = null;
    this.target = null;
    this.drawn = null;
    this.misses = 0;
  }
}

/** An SVG path round the quad with its corners rounded by about `r`. */
export function roundedQuadPath(q: Quad, r: number): string {
  const n = (v: number) => Math.round(v * 10) / 10;
  const toward = (from: Pt, to: Pt): Pt => {
    const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const d = Math.min(r, len / 2) / len;
    return { x: from.x + (to.x - from.x) * d, y: from.y + (to.y - from.y) * d };
  };
  let path = "";
  for (let i = 0; i < 4; i++) {
    const p = q[i]!;
    const a = toward(p, q[(i + 3) % 4]!);
    const b = toward(p, q[(i + 1) % 4]!);
    path += `${i ? "L" : "M"}${n(a.x)} ${n(a.y)}Q${n(p.x)} ${n(p.y)} ${n(b.x)} ${n(b.y)}`;
  }
  return `${path}Z`;
}

/** The CSS transform that lays a `w`×`h` box (origin top left) onto the quad. Throws on a degenerate quad. */
export function quadTransform(w: number, h: number, q: Quad): string {
  const m = homography(
    [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
    ],
    q,
  );
  const f = (v: number) => (Math.abs(v) < 1e-12 ? "0" : v.toFixed(10));
  const [a, b, c, d, e, g, i, j] = m.map(f);
  return `matrix3d(${a},${d},0,${i},${b},${e},0,${j},0,0,1,0,${c},${g},0,1)`;
}

/** How long the receipt takes to leave the frame and settle as a card. */
export const POP_MS = 360;

/** The flying card at `t` (0..1): from the paper in the frame to the card's place, lifting a little on the way. */
export function popQuad(from: Quad, to: Quad, t: number): Quad {
  const e = 1 - (1 - t) ** 3;
  return scaleQuad(lerpQuad(from, to, e), 1 + 0.05 * Math.sin(Math.PI * t));
}

/** A box as a quad. */
export function boxQuad(b: Box): Quad {
  return [
    { x: b.x, y: b.y },
    { x: b.x + b.w, y: b.y },
    { x: b.x + b.w, y: b.y + b.h },
    { x: b.x, y: b.y + b.h },
  ];
}
