import { quadShift, type Quad } from "@web-console-next/lib/receipt-detect";
import {
  HOLD_MISSES,
  QuadFollower,
  alignCorners,
  boxQuad,
  coverBox,
  popQuad,
  quadInBox,
  quadTransform,
  roundedQuadPath,
} from "@web-console-next/lib/receipt-overlay";

const rect = (x: number, y: number, w: number, h: number): Quad => boxQuad({ x, y, w, h });
const A = rect(0.2, 0.2, 0.4, 0.6);
const B = rect(0.3, 0.2, 0.4, 0.6);

/** Where a CSS matrix3d puts a point of the element. */
function project(css: string, x: number, y: number) {
  const m = css.slice("matrix3d(".length, -1).split(",").map(Number);
  const w = m[3]! * x + m[7]! * y + m[15]!;
  return { x: (m[0]! * x + m[4]! * y + m[12]!) / w, y: (m[1]! * x + m[5]! * y + m[13]!) / w };
}

describe("coverBox (LS-6)", () => {
  it("fills the view and centres what is cut off", () => {
    expect(coverBox(400, 800, 1080, 1920)).toEqual({ x: -25, y: 0, w: 450, h: 800 });
    expect(coverBox(800, 400, 1600, 1200)).toEqual({ x: 0, y: -100, w: 800, h: 600 });
  });

  it("maps frame fractions into the view", () => {
    const q = quadInBox(rect(0, 0, 1, 0.5), coverBox(400, 800, 1080, 1920));
    expect(q[0]).toEqual({ x: -25, y: 0 });
    expect(q[2]).toEqual({ x: 425, y: 400 });
  });
});

describe("QuadFollower (LS-6)", () => {
  it("draws nothing until a receipt is really found", () => {
    const f = new QuadFollower();
    expect(f.push(null)).toBe(false);
    expect(f.held).toBeNull();
    expect(f.step(16)).toBeNull();
  });

  it("eases toward new corners instead of jumping, and arrives", () => {
    const f = new QuadFollower();
    f.push(A);
    f.step(5000);
    f.push(B);
    const first = f.step(16)!;
    expect(first.arrived).toBe(false);
    expect(quadShift(first.quad, A)).toBeGreaterThan(0);
    expect(quadShift(first.quad, A)).toBeLessThan(0.03);
    let last = quadShift(first.quad, B);
    let s = first;
    for (let i = 0; i < 60 && !s.arrived; i++) {
      s = f.step(16)!;
      expect(quadShift(s.quad, B)).toBeLessThanOrEqual(last);
      last = quadShift(s.quad, B);
    }
    expect(s).toEqual({ quad: B, arrived: true });
  });

  it("covers the same ground whatever the frame rate", () => {
    const run = (dt: number) => {
      const f = new QuadFollower();
      f.push(A);
      f.step(5000);
      f.push(B);
      let q = A;
      for (let t = 0; t < 96; t += dt) q = f.step(dt)!.quad;
      return q;
    };
    expect(quadShift(run(8), run(32))).toBeLessThan(1e-9);
  });

  it("holds through a dropped look or two, then lets go", () => {
    const f = new QuadFollower();
    f.push(A);
    for (let i = 0; i < HOLD_MISSES; i++) expect(f.push(null)).toBe(true);
    expect(f.held).toBe(A);
    expect(f.push(A)).toBe(true);
    for (let i = 0; i < HOLD_MISSES; i++) f.push(null);
    expect(f.push(null)).toBe(false);
    expect(f.held).toBeNull();
    expect(f.step(16)).toBeNull();
  });

  it("does not spin when the detector renumbers the corners", () => {
    const turned = [A[1], A[2], A[3], A[0]] as Quad;
    expect(alignCorners(A, turned)).toEqual(A);
    const f = new QuadFollower();
    f.push(A);
    f.step(5000);
    f.push(turned);
    expect(quadShift(f.step(16)!.quad, A)).toBe(0);
    // The crop still uses what the detector said.
    expect(f.held).toBe(turned);
  });
});

describe("roundedQuadPath (LS-6)", () => {
  it("starts and ends each side short of the corner", () => {
    expect(roundedQuadPath(rect(0, 0, 100, 200), 10)).toBe(
      "M0 10Q0 0 10 0L90 0Q100 0 100 10L100 190Q100 200 90 200L10 200Q0 200 0 190Z",
    );
  });

  it("never rounds past the middle of a short side", () => {
    expect(roundedQuadPath(rect(0, 0, 10, 200), 50)).toContain("Q0 0 5 0");
  });
});

describe("the capture animation (LS-6)", () => {
  const paper: Quad = [
    { x: 90, y: 120 },
    { x: 280, y: 100 },
    { x: 330, y: 560 },
    { x: 60, y: 600 },
  ];
  const card = rect(100, 80, 200, 400);

  it("lays the card exactly on the paper's corners", () => {
    const css = quadTransform(200, 400, paper);
    [[0, 0], [200, 0], [200, 400], [0, 400]].forEach(([x, y], i) => {
      const p = project(css, x!, y!);
      expect(p.x).toBeCloseTo(paper[i]!.x, 3);
      expect(p.y).toBeCloseTo(paper[i]!.y, 3);
    });
  });

  it("goes from the paper to the card's place, lifting on the way", () => {
    expect(quadShift(popQuad(paper, card, 0), paper)).toBeLessThan(1e-9);
    expect(quadShift(popQuad(paper, card, 1), card)).toBeLessThan(1e-9);
    // Card to card: only the lift is left, so the middle is wider than either end.
    const mid = popQuad(card, card, 0.5);
    expect(mid[1].x - mid[0].x).toBeCloseTo(210, 6);
  });
});
