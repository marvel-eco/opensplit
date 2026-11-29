"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { Gauge, ReceiptText, Trash2 } from "lucide-react";
import type { SplitBill } from "@saas/contracts/splits";
import { formatCents } from "@/lib/splits-format";
import { cn } from "@/lib/cn";

/** Account → Bills: scans waiting to be split, and the ones already split. */
export function BillsList({
  bills,
  loading,
  onSplit,
  onDelete,
  onScan,
}: {
  bills: SplitBill[];
  loading: boolean;
  onSplit: (bill: SplitBill) => void;
  onDelete: (bill: SplitBill) => void;
  onScan: () => void;
}) {
  const pending = bills.filter((b) => b.status === "pending");
  const used = bills.filter((b) => b.status === "used");

  const row = (b: SplitBill, i: number) => {
    const Icon = b.kind === "odometer" ? Gauge : ReceiptText;
    const title = b.merchant ?? (b.kind === "odometer" ? "Odometer" : "Receipt");
    return (
      <motion.li
        key={b.id}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: Math.min(i, 8) * 0.03 }}
        className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 last:border-0"
      >
        <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", b.status === "pending" ? "bg-[var(--sw-tint)] text-[var(--sw-pos)]" : "bg-[var(--sw-bg-3)] text-[var(--sw-muted)]")}>
          <Icon className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[17px]">{title}</span>
          <span className="block truncate text-[13px] text-[var(--sw-muted)]">
            {new Date(b.date ?? b.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
            {b.scan.receipt ? ` · ${b.scan.receipt.items.length} items` : ""}
            {b.status === "used" ? " · split" : ""}
          </span>
        </span>
        {b.totalCents != null && b.currency && <span className="text-[15px] font-bold tabular-nums">{formatCents(b.totalCents, b.currency)}</span>}
        {b.status === "pending" ? (
          <button type="button" onClick={() => onSplit(b)} className="rounded-full bg-[var(--sw-teal)] px-3.5 py-1.5 text-[13px] font-bold text-white">
            Split
          </button>
        ) : null}
        <button type="button" aria-label={`Delete ${title}`} onClick={() => onDelete(b)} className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--sw-muted)]">
          <Trash2 className="h-4 w-4" />
        </button>
      </motion.li>
    );
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={onScan}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--sw-line-strong)] py-4 text-[15px] font-bold text-[var(--sw-pos)]"
      >
        <ReceiptText className="h-5 w-5" /> Scan a receipt
      </button>
      {loading && bills.length === 0 ? (
        <p className="px-1 pt-4 text-[15px] text-[var(--sw-muted)]">Loading…</p>
      ) : bills.length === 0 ? (
        <p className="px-1 pt-4 text-center text-[15px] text-[var(--sw-muted)]">
          No bills yet. Scan a receipt and choose “Split later” to keep it here.
        </p>
      ) : (
        <>
          {pending.length > 0 && (
            <>
              <p className="px-1 pb-1 pt-4 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">To split · {pending.length}</p>
              <ul className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">{pending.map(row)}</ul>
            </>
          )}
          {used.length > 0 && (
            <>
              <p className="px-1 pb-1 pt-4 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">Already split</p>
              <ul className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">{used.map((b, i) => row(b, i + pending.length))}</ul>
            </>
          )}
        </>
      )}
    </div>
  );
}
