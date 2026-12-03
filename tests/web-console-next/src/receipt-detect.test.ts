import {
  SteadyTracker,
  applyH,
  detectReceipt,
  homography,
  otsu,
  outputSize,
  quadShift,
  sharpness,
  warpQuad,
  type Quad,
} from "@web-console-next/lib/receipt-detect";

/** A dark frame with a bright quad (in pixel corners) drawn on it. */
function frame(w: number, h: number, corners: Array<[number, number]> | null, paper = 230, table = 60): Uint8Array {
  const g = new Uint8Array(w * h).fill(table);
  if (!corners) return g;
  const inside = (x: number, y: number) => {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = corners[i]!;
      const [bx, by] = corners[(i + 1) % 4]!;
      const c = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
      if (c === 0) continue;
      const s = Math.sign(c);
      if (sign === 0) sign = s;
      else if (s !== sign) return false;
    }
    return true;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) g[y * w + x] = paper;
  return g;
}

const near = (q: Quad, expected: Array<[number, number]>, tol = 0.03) =>
  q.every((p, i) => Math.abs(p.x - expected[i]![0]) < tol && Math.abs(p.y - expected[i]![1]) < tol);

describe("detectReceipt (RS-6)", () => {
  it("finds an upright receipt's corners", () => {
    const g = frame(160, 120, [[40, 10], [120, 10], [120, 110], [40, 110]]);
    const q = detectReceipt(g, 160, 120)!;
    expect(q).not.toBeNull();
    expect(near(q, [[40 / 159, 10 / 119], [120 / 159, 10 / 119], [120 / 159, 110 / 119], [40 / 159, 110 / 119]])).toBe(true);
  });

  it("finds a tilted receipt", () => {
    const g = frame(160, 120, [[60, 8], [130, 30], [100, 112], [30, 90]]);
    const q = detectReceipt(g, 160, 120)!;
    expect(q).not.toBeNull();
    expect(near(q, [[60 / 159, 8 / 119], [130 / 159, 30 / 119], [100 / 159, 112 / 119], [30 / 159, 90 / 119]], 0.04)).toBe(true);
  });

  it("finds nothing in an empty frame, a tiny speck, or a frame that is all paper", () => {
    expect(detectReceipt(frame(160, 120, null), 160, 120)).toBeNull();
    expect(detectReceipt(frame(160, 120, [[10, 10], [20, 10], [20, 20], [10, 20]]), 160, 120)).toBeNull();
    expect(detectReceipt(frame(160, 120, [[0, 0], [159, 0], [159, 119], [0, 119]]), 160, 120)).toBeNull();
  });

  it("finds nothing without contrast", () => {
    expect(detectReceipt(frame(160, 120, [[40, 10], [120, 10], [120, 110], [40, 110]], 120, 100), 160, 120)).toBeNull();
  });
});

describe("otsu and sharpness", () => {
  it("splits two tones between them", () => {
    const t = otsu(frame(50, 50, [[10, 10], [40, 10], [40, 40], [10, 40]]));
    expect(t).toBeGreaterThanOrEqual(60);
    expect(t).toBeLessThan(230);
  });

  it("scores crisp edges above a flat frame", () => {
    const crisp = frame(80, 60, [[20, 10], [60, 10], [60, 50], [20, 50]]);
    expect(sharpness(crisp, 80, 60)).toBeGreaterThan(sharpness(frame(80, 60, null), 80, 60));
  });
});

describe("SteadyTracker", () => {
  const q: Quad = [
    { x: 0.2, y: 0.1 },
    { x: 0.8, y: 0.1 },
    { x: 0.8, y: 0.9 },
    { x: 0.2, y: 0.9 },
  ];

  it("fires once a sharp receipt holds still", () => {
    const t = new SteadyTracker();
    let p = 0;
    for (let i = 0; i < 10; i++) p = t.push(q, 100);
    expect(p).toBe(1);
  });

  it("starts over when the receipt moves or disappears, and waits for focus", () => {
    const t = new SteadyTracker();
    for (let i = 0; i < 4; i++) t.push(q, 100);
    const moved = q.map((c) => ({ x: c.x + 0.1, y: c.y })) as Quad;
    expect(quadShift(q, moved)).toBeGreaterThan(0.05);
    expect(t.push(moved, 100)).toBe(0);
    expect(t.push(null, 100)).toBe(0);
    const blurry = new SteadyTracker();
    let p = 0;
    for (let i = 0; i < 10; i++) p = blurry.push(q, 5);
    expect(p).toBeLessThan(1);
  });
});

describe("straightening", () => {
  it("maps the rectangle's corners onto the quad", () => {
    const quad = [
      { x: 10, y: 5 },
      { x: 90, y: 20 },
      { x: 80, y: 95 },
      { x: 5, y: 70 },
    ];
    const rect = [
      { x: 0, y: 0 },
      { x: 99, y: 0 },
      { x: 99, y: 49 },
      { x: 0, y: 49 },
    ];
    const hm = homography(rect, quad);
    rect.forEach((p, i) => {
      const m = applyH(hm, p.x, p.y);
      expect(m.x).toBeCloseTo(quad[i]!.x, 6);
      expect(m.y).toBeCloseTo(quad[i]!.y, 6);
    });
  });

  it("caps the output's long edge", () => {
    const s = outputSize([{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 1000 }, { x: 0, y: 1000 }], 1600);
    expect(s).toEqual({ w: 1600, h: 400 });
  });

  it("copies an axis-aligned crop exactly", () => {
    const sw = 4;
    const sh = 4;
    const src = new Uint8ClampedArray(sw * sh * 4);
    for (let i = 0; i < sw * sh; i++) src.set([i * 10, 0, 0, 255], i * 4);
    const out = warpQuad(src, sw, sh, [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }, { x: 1, y: 2 }], 2, 2);
    expect(Array.from(out.filter((_, i) => i % 4 === 0))).toEqual([50, 60, 90, 100]);
  });
});
