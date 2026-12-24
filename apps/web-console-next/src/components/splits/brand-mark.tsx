"use client";

import * as React from "react";
import { motion } from "framer-motion";

/**
 * The SplitEco mark (OL-2): a gold coin with a milled edge, cut in two, on
 * black. The halves sit apart and slid along the cut. `animate` plays the
 * launch motion: the tile springs in with the coin whole, then the halves
 * part. `beat` keeps the tile still and has the halves close and part once,
 * starting and ending where the still mark has them. The same drawing, at the
 * same proportions, is the launcher icon (`apps/mobile/assets/mark.svg`).
 */
const LEFT = "352.8,-132.1 159.2,644.1 -228.9,547.3 -35.3,-228.9";
const RIGHT = "352.8,-132.1 159.2,644.1 547.3,740.9 740.9,-35.3";
const NOTCHES = [12.86, 38.57, 64.29, 90.0, 115.71, 141.43, 167.14, 192.86, 218.57, 244.29, 270.0, 295.71, 321.43, 347.14];
const LEFT_AT = { x: -22.8, y: 25.2 };
const RIGHT_AT = { x: 22.8, y: -25.2 };
const WHOLE = { x: 0, y: 0 };

function Coin({ id, animate = false, beat = false }: { id: string; animate?: boolean; beat?: boolean }) {
  const part = beat
    ? { duration: 0.7, times: [0, 0.4, 1], ease: "easeInOut" as const, delay: 0.1 }
    : { type: "spring" as const, stiffness: 260, damping: 18, delay: 0.45 };
  const to = (at: { x: number; y: number }) => (beat ? { x: [at.x, 0, at.x], y: [at.y, 0, at.y] } : at);
  return (
    <>
      <defs>
        <mask id={`${id}k`} maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512">
          <rect width="512" height="512" fill="#000" />
          <circle cx="256" cy="256" r="128" fill="#fff" />
          {NOTCHES.map((a) => (
            <rect key={a} x="249" y="124" width="14" height="18" rx="5" fill="#000" transform={`rotate(${a} 256 256)`} />
          ))}
        </mask>
        <clipPath id={`${id}l`}>
          <polygon points={LEFT} />
        </clipPath>
        <clipPath id={`${id}r`}>
          <polygon points={RIGHT} />
        </clipPath>
      </defs>
      <motion.g initial={animate ? WHOLE : LEFT_AT} animate={to(LEFT_AT)} transition={part}>
        <g clipPath={`url(#${id}l)`}>
          <rect width="512" height="512" fill="#F5A524" mask={`url(#${id}k)`} />
        </g>
      </motion.g>
      <motion.g initial={animate ? WHOLE : RIGHT_AT} animate={to(RIGHT_AT)} transition={part}>
        <g clipPath={`url(#${id}r)`}>
          <rect width="512" height="512" fill="#FFC857" mask={`url(#${id}k)`} />
        </g>
      </motion.g>
    </>
  );
}

export function BrandMark({ size = 80, animate = false, beat = false }: { size?: number; animate?: boolean; beat?: boolean }) {
  const id = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  const r = Math.round(size * 0.28);
  if (!animate) {
    return (
      <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden style={{ borderRadius: r }}>
        <rect width="512" height="512" fill="#000" />
        <Coin id={id} beat={beat} />
      </svg>
    );
  }
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      aria-hidden
      initial={{ scale: 0.6, rotate: -12, opacity: 0 }}
      animate={{ scale: 1, rotate: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 240, damping: 16 }}
      style={{ borderRadius: r, boxShadow: "0 14px 36px rgba(0,0,0,0.28)" }}
    >
      <rect width="512" height="512" fill="#000" />
      <Coin id={id} animate />
    </motion.svg>
  );
}
