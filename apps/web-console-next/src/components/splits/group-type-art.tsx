"use client";

import * as React from "react";
import type { SplitGroupType } from "@saas/contracts/splits";

/**
 * Small illustrated scenes for group types. Each one is a flat, colourful
 * SVG with its own loop (smoke rises, the plane flies, hearts beat), played
 * only while `playing`. Reduced motion keeps them still.
 */
const CSS = `
.gta * { transform-box: fill-box; transform-origin: center; }
.gta.on .gta-smoke1 { animation: gta-smoke 2.4s ease-out infinite; }
.gta.on .gta-smoke2 { animation: gta-smoke 2.4s ease-out .8s infinite; }
.gta.on .gta-smoke3 { animation: gta-smoke 2.4s ease-out 1.6s infinite; }
.gta.on .gta-window { animation: gta-glow 2.4s ease-in-out infinite; }
.gta.on .gta-plane { animation: gta-fly 2.6s ease-in-out infinite; }
.gta.on .gta-cloud1 { animation: gta-drift 2.6s linear infinite; }
.gta.on .gta-cloud2 { animation: gta-drift 2.6s linear 1.3s infinite; }
.gta.on .gta-heart1 { animation: gta-beat 1.4s ease-in-out infinite; }
.gta.on .gta-heart2 { animation: gta-beat 1.4s ease-in-out .35s infinite; }
.gta.on .gta-dot { animation: gta-hop 1.5s ease-in-out infinite; }
.gta.on .gta-sq { animation: gta-hop 1.5s ease-in-out .2s infinite; }
.gta.on .gta-tri { animation: gta-hop 1.5s ease-in-out .4s infinite; }
@keyframes gta-smoke { 0% { opacity: 0; transform: translate(0,0) scale(.5); } 25% { opacity: .9; } 100% { opacity: 0; transform: translate(4px,-14px) scale(1.4); } }
@keyframes gta-glow { 0%,100% { opacity: 1; } 50% { opacity: .55; } }
@keyframes gta-fly { 0% { transform: translate(-28px,10px) rotate(-8deg); opacity: 0; } 15% { opacity: 1; } 50% { transform: translate(0,0) rotate(-8deg); } 85% { opacity: 1; } 100% { transform: translate(28px,-10px) rotate(-8deg); opacity: 0; } }
@keyframes gta-drift { 0% { transform: translateX(18px); opacity: 0; } 20%,80% { opacity: 1; } 100% { transform: translateX(-18px); opacity: 0; } }
@keyframes gta-beat { 0%,100% { transform: scale(1); } 15% { transform: scale(1.18); } 30% { transform: scale(.96); } 45% { transform: scale(1.08); } }
@keyframes gta-hop { 0%,60%,100% { transform: translateY(0); } 30% { transform: translateY(-6px); } }
@media (prefers-reduced-motion: reduce) { .gta * { animation: none !important; } }
`;

function Home() {
  return (
    <>
      <rect width="48" height="48" fill="#ffe9c7" />
      <circle cx="38" cy="11" r="5" fill="#ffc94d" />
      <rect x="0" y="38" width="48" height="10" fill="#7fd18b" />
      <circle className="gta-smoke1" cx="31" cy="10" r="2.6" fill="#ffffff" opacity="0" />
      <circle className="gta-smoke2" cx="31" cy="10" r="2.6" fill="#ffffff" opacity="0" />
      <circle className="gta-smoke3" cx="31" cy="10" r="2.6" fill="#ffffff" opacity="0" />
      <rect x="28" y="12" width="5" height="9" fill="#9a5b3c" />
      <rect x="12" y="24" width="24" height="16" rx="1.5" fill="#fff6ea" />
      <path d="M9 25.5 24 13l15 12.5z" fill="#f2603f" strokeLinejoin="round" stroke="#f2603f" strokeWidth="2" />
      <rect x="21" y="30" width="6" height="10" rx="1" fill="#5b8def" />
      <rect className="gta-window" x="14.5" y="28" width="5" height="5" rx="1" fill="#ffd34d" />
      <rect className="gta-window" x="28.5" y="28" width="5" height="5" rx="1" fill="#ffd34d" />
    </>
  );
}

function Trip() {
  return (
    <>
      <rect width="48" height="48" fill="#cfe9ff" />
      <circle cx="10" cy="11" r="5" fill="#ffd34d" />
      <g className="gta-cloud1">
        <ellipse cx="34" cy="14" rx="7" ry="3.5" fill="#ffffff" />
        <ellipse cx="31" cy="12" rx="4" ry="3" fill="#ffffff" />
      </g>
      <g className="gta-cloud2">
        <ellipse cx="14" cy="36" rx="6" ry="3" fill="#ffffff" />
      </g>
      <g className="gta-plane">
        <path d="M12 27h21l5-2.5c1.6-.8 3 .9 1.8 2.2L36 30H14z" fill="#ffffff" stroke="#3b6fd6" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M22 27l6-8h3l-3 8z" fill="#ff6b5b" />
        <path d="M21 30l5 5h3l-2-5z" fill="#ff6b5b" />
        <path d="M13 27l-2-5h3l3 5z" fill="#3b6fd6" />
        <circle cx="31" cy="28.3" r="0.9" fill="#3b6fd6" />
        <circle cx="28" cy="28.3" r="0.9" fill="#3b6fd6" />
        <circle cx="25" cy="28.3" r="0.9" fill="#3b6fd6" />
      </g>
    </>
  );
}

function Couple() {
  const heart = "M0 -4c-2-4-9-3-9 2.5C-9 4 0 9 0 9s9-5 9-10.5C9-7-2-8 0-4z";
  return (
    <>
      <rect width="48" height="48" fill="#ffe1ea" />
      <circle cx="9" cy="10" r="1.6" fill="#ff8fb1" />
      <circle cx="40" cy="38" r="1.8" fill="#ff8fb1" />
      <circle cx="39" cy="9" r="1.2" fill="#ffffff" />
      <g transform="translate(19 23)">
        <path className="gta-heart1" d={heart} fill="#ff4d7d" />
      </g>
      <g transform="translate(29 27)">
        <path className="gta-heart2" d={heart} fill="#ff9a3c" stroke="#ffe1ea" strokeWidth="1.6" />
      </g>
    </>
  );
}

function Other() {
  return (
    <>
      <rect width="48" height="48" fill="#ece6ff" />
      <rect x="0" y="36" width="48" height="12" fill="#d8ceff" />
      <circle className="gta-dot" cx="13" cy="30" r="6" fill="#ff6b5b" />
      <rect className="gta-sq" x="19" y="24" width="11" height="11" rx="2" fill="#3ecf8e" />
      <path className="gta-tri" d="M36 23l7 12H29z" fill="#ffb020" strokeLinejoin="round" stroke="#ffb020" strokeWidth="1.5" />
    </>
  );
}

function Personal() {
  return (
    <>
      <rect width="48" height="48" fill="#e6f7ef" />
      <circle className="gta-dot" cx="24" cy="19" r="7" fill="#3ecf8e" />
      <path d="M11 44c1-8 6-12 13-12s12 4 13 12z" fill="#1aa86b" />
    </>
  );
}

const SCENES: Record<SplitGroupType, () => React.ReactElement> = {
  home: Home,
  trip: Trip,
  couple: Couple,
  other: Other,
  personal: Personal,
};

export function GroupTypeArt({
  type,
  size,
  playing = false,
  radius,
}: {
  type: SplitGroupType;
  size: number;
  playing?: boolean;
  /** Corner radius in px; defaults to the app's rounded-square tile. */
  radius?: number;
}) {
  const rx = radius === undefined ? 14 : (radius * 48) / size;
  const Scene = SCENES[type] ?? Other;
  const clip = React.useId().replace(/:/g, "");
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={`gta shrink-0${playing ? " on" : ""}`}
      aria-hidden
    >
      <style>{CSS}</style>
      <clipPath id={clip}>
        <rect width="48" height="48" rx={rx} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <Scene />
      </g>
    </svg>
  );
}
