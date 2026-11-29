"use client";

import * as React from "react";
import { motion } from "framer-motion";

/**
 * The SplitEco mark: a white coin split by a curved, leaf-like line on green.
 * `animate` plays the launch motion: the tile springs in, the coin fills, the
 * split draws through it, then the two halves settle.
 */
export function BrandMark({ size = 80, animate = false }: { size?: number; animate?: boolean }) {
  const r = Math.round(size * 0.28);
  if (!animate) {
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden>
        <rect width="100" height="100" rx="28" fill="#1f8a6d" />
        <circle cx="50" cy="50" r="27" fill="#fff" />
        <path d="M31 69 C40 58 60 42 69 31" fill="none" stroke="#1f8a6d" strokeWidth="7" strokeLinecap="round" />
        <path d="M69 31 C76 22 86 22 88 14 C78 14 71 18 69 31 Z" fill="#bff0dc" />
      </svg>
    );
  }
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden
      initial={{ scale: 0.6, rotate: -12, opacity: 0 }}
      animate={{ scale: 1, rotate: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 240, damping: 16 }}
      style={{ borderRadius: r, boxShadow: "0 14px 36px rgba(31,138,109,0.35)" }}
    >
      <rect width="100" height="100" rx="28" fill="#1f8a6d" />
      <motion.circle
        cx="50"
        cy="50"
        fill="#fff"
        initial={{ r: 0 }}
        animate={{ r: 27 }}
        transition={{ type: "spring", stiffness: 300, damping: 15, delay: 0.15 }}
      />
      <motion.path
        d="M31 69 C40 58 60 42 69 31"
        fill="none"
        stroke="#1f8a6d"
        strokeWidth="7"
        strokeLinecap="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.45, delay: 0.5, ease: "easeInOut" }}
      />
      {/* a small leaf sprouting from the split */}
      <motion.path
        d="M69 31 C76 22 86 22 88 14 C78 14 71 18 69 31 Z"
        fill="#bff0dc"
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 400, damping: 14, delay: 0.9 }}
        style={{ transformOrigin: "69px 31px" }}
      />
    </motion.svg>
  );
}
